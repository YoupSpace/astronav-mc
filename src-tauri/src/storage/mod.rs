use crate::{
    domain::*,
    error::{AppError, Result},
    flights,
};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};
struct ExampleFlight {
    /// Fixed, so the flight stays recognizable when its metadata is damaged.
    id: &'static str,
    filename: &'static str,
    csv: &'static [u8],
}
/// Real flights by YoupSpace. The file name names the owner, because exports and lists show only that.
const EXAMPLES: [ExampleFlight; 2] = [
    ExampleFlight {
        id: "5d0f6c1e-3b44-4a53-9c0e-a57f00000003",
        filename: "YoupSpace example B4-4.csv",
        csv: include_bytes!("../../example-flights/flight-3-b4-4.csv"),
    },
    ExampleFlight {
        id: "5d0f6c1e-3b44-4a53-9c0e-a57f00000004",
        filename: "YoupSpace example C6-5.csv",
        csv: include_bytes!("../../example-flights/flight-4-c6-5.csv"),
    },
];
fn example(id: &str) -> Option<&'static ExampleFlight> {
    EXAMPLES.iter().find(|flight| flight.id == id)
}
#[derive(Clone)]
pub struct FlightLibrary {
    root: PathBuf,
}
impl FlightLibrary {
    pub fn new(root: PathBuf) -> Result<Self> {
        let flights = root.join("flights");
        fs::create_dir_all(&flights).map_err(|e| AppError::Storage(e.to_string()))?;
        // An import interrupted between writing metadata.json and the final rename
        // leaves a staging folder behind; nothing else ever reuses it.
        if let Ok(entries) = fs::read_dir(&flights) {
            for entry in entries.flatten() {
                let stale = entry.file_name().to_string_lossy().starts_with(".import-")
                    && entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
                if stale && let Err(error) = fs::remove_dir_all(entry.path()) {
                    tracing::warn!(path = %entry.path().display(), %error, "could not remove stale import folder");
                }
            }
        }
        Ok(Self { root })
    }
    fn flights(&self) -> PathBuf {
        self.root.join("flights")
    }
    /// Adds the example flights once. The marker keeps a deleted example from coming back.
    pub fn add_examples(&self) -> Result<()> {
        if self.examples_marker().exists() {
            return Ok(());
        }
        self.set_examples(true)
    }
    fn examples_marker(&self) -> PathBuf {
        self.root.join("example-flights-added")
    }
    /// Puts every missing example flight in the library, or takes all of them out.
    pub fn set_examples(&self, shown: bool) -> Result<()> {
        for flight in &EXAMPLES {
            let present = self.flights().join(flight.id).exists();
            if !shown && present {
                self.delete(flight.id)?;
            }
            if !shown || present {
                continue;
            }
            self.store(
                flight.id.into(),
                &flights::parse_reader(flight.csv)?,
                hash_bytes(flight.csv),
                None,
                flight.filename.into(),
                |original| {
                    fs::write(original, flight.csv).map_err(|e| AppError::Storage(e.to_string()))
                },
            )?;
        }
        fs::write(self.examples_marker(), b"").map_err(|e| AppError::Storage(e.to_string()))
    }
    pub fn list(&self) -> Result<Vec<LibraryMetadata>> {
        let mut out = Vec::new();
        for e in fs::read_dir(self.flights())
            .map_err(|e| AppError::Storage(e.to_string()))?
            .flatten()
        {
            // Dot-prefixed folders are in-progress (or abandoned) imports.
            if !e.path().is_dir() || e.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            match self.metadata(&e.path()) {
                Ok(Some(mut metadata)) => {
                    if metadata.altitude_curve.is_none() || metadata.summary.is_none() {
                        self.add_missing_values(&e.path(), &mut metadata);
                    }
                    out.push(metadata)
                }
                Ok(None) => {
                    if let Ok(metadata) = self.recover_metadata(&e.path()) {
                        out.push(metadata);
                    }
                }
                // One unreadable entry (e.g. locked by antivirus) must not hide
                // the rest of the library; it reappears on the next listing.
                Err(error) => {
                    tracing::warn!(path = %e.path().display(), %error, "skipped unreadable library entry")
                }
            }
        }
        // The user's own flights first, newest import on top.
        out.sort_by(|a, b| {
            a.example
                .cmp(&b.example)
                .then_with(|| b.imported_at.cmp(&a.imported_at))
        });
        Ok(out)
    }
    /// `Ok(None)` means missing or damaged, so rebuild it. Other IO errors are returned, so a
    /// briefly locked file is never overwritten.
    fn metadata(&self, dir: &Path) -> Result<Option<LibraryMetadata>> {
        let p = dir.join("metadata.json");
        let bytes = match fs::read(&p) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(AppError::Storage(format!("{}: {e}", p.display()))),
        };
        match serde_json::from_slice(&bytes) {
            Ok(metadata) => Ok(Some(metadata)),
            Err(e) => {
                tracing::warn!(path = %p.display(), error = %e, "damaged library metadata");
                Ok(None)
            }
        }
    }
    /// Upgrades metadata from an older version once. Without it the flight only misses its preview and summary.
    fn add_missing_values(&self, dir: &Path, metadata: &mut LibraryMetadata) {
        let Ok(data) = parse_local(&dir.join("original.csv")) else {
            return;
        };
        metadata.altitude_curve = Some(data.analysis.altitude_curve);
        metadata.summary = Some(data.analysis.summary);
        let tmp = dir.join(format!(".metadata.tmp-{}", uuid::Uuid::new_v4()));
        let saved = serde_json::to_vec_pretty(metadata)
            .map_err(std::io::Error::from)
            .and_then(|bytes| {
                let mut file = File::create(&tmp)?;
                file.write_all(&bytes)?;
                file.sync_all()
            })
            .and_then(|_| replace_file(&tmp, &dir.join("metadata.json")));
        if let Err(error) = saved {
            let _ = fs::remove_file(&tmp);
            tracing::warn!(path = %dir.display(), %error, "could not save the upgraded metadata");
        }
    }
    fn recover_metadata(&self, dir: &Path) -> Result<LibraryMetadata> {
        let id = dir
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or_else(|| AppError::Storage("invalid flight directory name".into()))?;
        validate_id(id)?;
        let original = dir.join("original.csv");
        let data = parse_local(&original)?;
        let metadata = LibraryMetadata {
            schema_version: 1,
            flight_id: id.into(),
            device_type: "astronav-nano".into(),
            device_serial: None,
            source_filename: example(id)
                .map_or("Recovered flight.csv", |flight| flight.filename)
                .into(),
            imported_at: chrono::Utc::now().to_rfc3339(),
            duration_ms: data.analysis.duration_ms,
            sample_count: data.analysis.sample_count,
            maximum_altitude_m: data.analysis.maximum_altitude_m,
            maximum_velocity_mps: data.analysis.maximum_upward_velocity_mps,
            warnings: {
                let mut warnings = data.analysis.warnings;
                warnings.push(DataWarning {
                    code: "METADATA_RECOVERED".into(),
                    message: "Missing or damaged metadata was rebuilt from original.csv".into(),
                    row: None,
                });
                warnings
            },
            content_hash: hash_file(&original)?,
            altitude_curve: Some(data.analysis.altitude_curve),
            summary: Some(data.analysis.summary),
            example: example(id).is_some(),
        };
        let bytes =
            serde_json::to_vec_pretty(&metadata).map_err(|e| AppError::Storage(e.to_string()))?;
        fs::write(dir.join("metadata.json"), bytes)
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(metadata)
    }
    pub fn import(
        &self,
        source: &Path,
        serial: Option<String>,
        filename: String,
    ) -> Result<LibraryMetadata> {
        let data = flights::parse(source)?;
        let hash = hash_file(source)?;
        if let Some(found) = self.list()?.into_iter().find(|m| {
            m.device_serial == serial && m.source_filename == filename && m.content_hash == hash
        }) {
            return Ok(found);
        }
        self.store(
            uuid::Uuid::new_v4().to_string(),
            &data,
            hash,
            serial,
            filename,
            |original| copy_sync(source, original),
        )
    }
    /// Builds the flight in a hidden folder first, so a failure never leaves half a flight in the library.
    fn store(
        &self,
        id: String,
        data: &FlightData,
        hash: String,
        serial: Option<String>,
        filename: String,
        write_original: impl FnOnce(&Path) -> Result<()>,
    ) -> Result<LibraryMetadata> {
        let temp = self.flights().join(format!(".import-{id}"));
        fs::create_dir(&temp).map_err(|e| AppError::Storage(e.to_string()))?;
        let result = (|| {
            write_original(&temp.join("original.csv"))?;
            let a = &data.analysis;
            let meta = LibraryMetadata {
                schema_version: 1,
                flight_id: id.clone(),
                device_type: "astronav-nano".into(),
                device_serial: serial,
                source_filename: filename,
                imported_at: chrono::Utc::now().to_rfc3339(),
                duration_ms: a.duration_ms,
                sample_count: a.sample_count,
                maximum_altitude_m: a.maximum_altitude_m,
                maximum_velocity_mps: a.maximum_upward_velocity_mps,
                warnings: a.warnings.clone(),
                content_hash: hash,
                altitude_curve: Some(a.altitude_curve.clone()),
                summary: Some(a.summary.clone()),
                example: example(&id).is_some(),
            };
            let bytes =
                serde_json::to_vec_pretty(&meta).map_err(|e| AppError::Storage(e.to_string()))?;
            let mut f = File::create(temp.join("metadata.json"))
                .map_err(|e| AppError::Storage(e.to_string()))?;
            f.write_all(&bytes)
                .and_then(|_| f.sync_all())
                .map_err(|e| AppError::Storage(e.to_string()))?;
            drop(f);
            fs::rename(&temp, self.flights().join(&id))
                .map_err(|e| AppError::Storage(e.to_string()))?;
            Ok(meta)
        })();
        if result.is_err() {
            let _ = fs::remove_dir_all(&temp);
        }
        result
    }
    pub fn load(&self, id: &str) -> Result<FlightData> {
        validate_id(id)?;
        parse_local(&self.flights().join(id).join("original.csv"))
    }
    pub fn delete(&self, id: &str) -> Result<()> {
        validate_id(id)?;
        let p = self.flights().join(id);
        if !p.is_dir() {
            return Err(AppError::NotFound);
        }
        fs::remove_dir_all(p).map_err(|e| AppError::Storage(e.to_string()))
    }
    pub fn export(&self, id: &str, dest: &Path) -> Result<()> {
        validate_id(id)?;
        copy_sync(&self.flights().join(id).join("original.csv"), dest)
    }
}
fn validate_id(id: &str) -> Result<()> {
    uuid::Uuid::parse_str(id)
        .map(|_| ())
        .map_err(|_| AppError::NotFound)
}
/// Parses a flight stored in the local library. `flights::parse` reports device
/// semantics (a missing file means the device was unplugged), which is wrong here.
fn parse_local(path: &Path) -> Result<FlightData> {
    flights::parse(path).map_err(|error| match error {
        AppError::Disconnected => AppError::NotFound,
        AppError::Read(message) => AppError::Storage(message),
        other => other,
    })
}
fn hash_file(p: &Path) -> Result<String> {
    let mut f = File::open(p).map_err(|e| AppError::Storage(e.to_string()))?;
    let mut h = Sha256::new();
    let mut b = [0; 65536];
    loop {
        let n = f
            .read(&mut b)
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if n == 0 {
            break;
        }
        h.update(&b[..n])
    }
    Ok(hex::encode(h.finalize()))
}
/// The content hash used to deduplicate imports.
pub fn hash_bytes(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}
fn copy_sync(src: &Path, dst: &Path) -> Result<()> {
    copy_sync_with(src, dst, |_, e| AppError::Storage(e.to_string()))
}
/// Copies through a temporary file, so a failed copy never destroys an earlier `dst`.
/// `open_error` lets device sources report a device error.
pub fn copy_sync_with(
    src: &Path,
    dst: &Path,
    open_error: impl FnOnce(&Path, std::io::Error) -> AppError,
) -> Result<()> {
    let mut input = File::open(src).map_err(|e| open_error(src, e))?;
    // Replacing the source with itself would leave only the empty temporary copy.
    if dst.exists()
        && let (Ok(a), Ok(b)) = (fs::canonicalize(src), fs::canonicalize(dst))
        && a == b
    {
        return Err(AppError::Storage(
            "the destination is the source file itself".into(),
        ));
    }
    let name = dst
        .file_name()
        .ok_or_else(|| AppError::Storage(format!("{}: not a file path", dst.display())))?;
    let tmp = dst.with_file_name(format!(
        ".{}.tmp-{}",
        name.to_string_lossy(),
        uuid::Uuid::new_v4()
    ));
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(|e| AppError::Storage(format!("{}: {e}", dst.display())))?;
    let copied = std::io::copy(&mut input, &mut output).and_then(|_| output.sync_all());
    drop(output);
    if let Err(e) = copied.and_then(|_| replace_file(&tmp, dst)) {
        let _ = fs::remove_file(&tmp);
        return Err(AppError::Storage(format!("{}: {e}", dst.display())));
    }
    Ok(())
}
/// Atomically moves `tmp` over `dest`, replacing any existing file.
pub fn replace_file(tmp: &Path, dest: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH, MoveFileExW,
        };
        let from: Vec<u16> = tmp.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = dest.as_os_str().encode_wide().chain(Some(0)).collect();
        let ok = unsafe {
            MoveFileExW(
                from.as_ptr(),
                to.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if ok == 0 {
            Err(std::io::Error::last_os_error())
        } else {
            Ok(())
        }
    }
    #[cfg(not(windows))]
    {
        fs::rename(tmp, dest)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    const FIXTURE: &str = "tests/fixtures/mock-nano/logs/Flight_00000001.csv";

    #[test]
    fn stale_import_folders_are_hidden_and_removed() {
        let root = tempfile::tempdir().unwrap();
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        library
            .import(Path::new(FIXTURE), Some("AN-1".into()), "Flight.csv".into())
            .unwrap();
        // Simulate a crash after metadata.json was written but before the rename.
        let stale = root
            .path()
            .join("flights")
            .join(format!(".import-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&stale).unwrap();
        fs::copy(FIXTURE, stale.join("original.csv")).unwrap();
        fs::write(stale.join("metadata.json"), b"{}").unwrap();
        assert_eq!(library.list().unwrap().len(), 1);
        FlightLibrary::new(root.path().to_path_buf()).unwrap();
        assert!(!stale.exists());
        assert_eq!(library.list().unwrap().len(), 1);
    }

    #[test]
    fn older_metadata_is_upgraded_once() {
        let root = tempfile::tempdir().unwrap();
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        let imported = library
            .import(Path::new(FIXTURE), Some("AN-1".into()), "Flight.csv".into())
            .unwrap();
        let dir = root.path().join("flights").join(&imported.flight_id);
        let path = dir.join("metadata.json");
        let mut old: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        for key in ["altitudeCurve", "summary"] {
            old.as_object_mut().unwrap().remove(key).unwrap();
        }
        fs::write(&path, serde_json::to_vec(&old).unwrap()).unwrap();

        let listed = library.list().unwrap().remove(0);
        assert!(!listed.altitude_curve.as_ref().unwrap().is_empty());
        assert_eq!(listed.altitude_curve, imported.altitude_curve);
        assert!(listed.summary.as_ref().unwrap().apogee_m.is_some());
        assert_eq!(listed.summary, imported.summary);
        assert_eq!(listed.imported_at, imported.imported_at);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        // The second listing reads the saved curve, so it works without the log.
        fs::remove_file(dir.join("original.csv")).unwrap();
        assert_eq!(
            library.list().unwrap()[0].altitude_curve,
            imported.altitude_curve
        );
    }

    #[test]
    fn example_flights_are_added_once_and_stay_deleted() {
        let root = tempfile::tempdir().unwrap();
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        let own = library
            .import(Path::new(FIXTURE), Some("AN-1".into()), "Flight.csv".into())
            .unwrap();
        library.add_examples().unwrap();

        let listed = library.list().unwrap();
        assert_eq!(listed.len(), 3);
        assert_eq!(listed[0].flight_id, own.flight_id, "own flights come first");
        assert!(!listed[0].example);
        for flight in &listed[1..] {
            assert!(flight.example);
            assert!(flight.source_filename.starts_with("YoupSpace example"));
            assert_eq!(flight.device_serial, None);
        }
        let apogees = EXAMPLES.map(|flight| {
            let data = library.load(flight.id).unwrap();
            data.analysis.summary.apogee_m.unwrap().round()
        });
        assert_eq!(apogees, [68.0, 192.0]);

        library.delete(EXAMPLES[0].id).unwrap();
        // The next start of the app.
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        library.add_examples().unwrap();
        let listed = library.list().unwrap();
        assert_eq!(listed.len(), 2);
        assert!(
            listed
                .iter()
                .all(|flight| flight.flight_id != EXAMPLES[0].id)
        );
    }

    #[test]
    fn the_setting_removes_and_restores_only_the_example_flights() {
        let root = tempfile::tempdir().unwrap();
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        let own = library
            .import(Path::new(FIXTURE), Some("AN-1".into()), "Flight.csv".into())
            .unwrap();
        library.add_examples().unwrap();

        library.set_examples(false).unwrap();
        library.add_examples().unwrap();
        let listed = library.list().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].flight_id, own.flight_id);

        library.set_examples(true).unwrap();
        assert_eq!(library.list().unwrap().len(), 3);
        // One deleted by hand comes back, the other is not added twice.
        library.delete(EXAMPLES[0].id).unwrap();
        library.set_examples(true).unwrap();
        assert_eq!(library.list().unwrap().len(), 3);
    }

    #[test]
    fn an_example_flight_with_damaged_metadata_is_still_an_example() {
        let root = tempfile::tempdir().unwrap();
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        library.add_examples().unwrap();
        let metadata = root
            .path()
            .join("flights")
            .join(EXAMPLES[1].id)
            .join("metadata.json");
        fs::write(metadata, b"damaged").unwrap();
        let listed = library.list().unwrap();
        let recovered = listed
            .iter()
            .find(|flight| flight.flight_id == EXAMPLES[1].id)
            .unwrap();
        assert!(recovered.example);
        assert_eq!(recovered.source_filename, EXAMPLES[1].filename);
    }

    #[test]
    fn missing_library_file_is_not_reported_as_disconnected_device() {
        let root = tempfile::tempdir().unwrap();
        let library = FlightLibrary::new(root.path().to_path_buf()).unwrap();
        let meta = library
            .import(Path::new(FIXTURE), None, "Flight.csv".into())
            .unwrap();
        fs::remove_file(
            root.path()
                .join("flights")
                .join(&meta.flight_id)
                .join("original.csv"),
        )
        .unwrap();
        assert!(matches!(
            library.load(&meta.flight_id),
            Err(AppError::NotFound)
        ));
    }

    #[test]
    fn hash_bytes_matches_hash_file() {
        let bytes = fs::read(FIXTURE).unwrap();
        assert_eq!(hash_bytes(&bytes), hash_file(Path::new(FIXTURE)).unwrap());
    }

    #[test]
    fn export_refuses_its_own_source_and_keeps_old_exports_on_failure() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("flight.csv");
        fs::write(&src, b"original").unwrap();
        let err = copy_sync(&src, &dir.path().join(".").join("flight.csv")).unwrap_err();
        assert!(matches!(err, AppError::Storage(_)));
        assert_eq!(fs::read(&src).unwrap(), b"original");
        let dst = dir.path().join("export.csv");
        fs::write(&dst, b"earlier export").unwrap();
        assert!(copy_sync(&dir.path().join("missing.csv"), &dst).is_err());
        assert_eq!(fs::read(&dst).unwrap(), b"earlier export");
        copy_sync(&src, &dst).unwrap();
        assert_eq!(fs::read(&dst).unwrap(), b"original");
        assert_eq!(
            fs::read_dir(dir.path()).unwrap().count(),
            2,
            "no temporary file is left behind"
        );
    }
}

use crate::error::{AppError, Result};
use serde::Deserialize;
use serde::Serialize;
use std::{
    fs,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

// The app is a GUI-subsystem binary, so Windows would open a console window
// for every console child such as ffmpeg/ffprobe unless told not to.
fn background_command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProgress {
    pub phase: String,
    pub percent: f64,
}

struct VideoInfo {
    width: u32,
    height: u32,
    fps: f64,
    duration: f64,
    audio_codec: Option<String>,
}

/// Audio codecs the MP4 container can hold without re-encoding.
const MP4_COMPATIBLE_AUDIO_CODECS: [&str; 4] = ["aac", "mp3", "ac3", "eac3"];

/// The export currently allowed to run. Only one export may run at a time so a
/// cancel request (or app exit) always targets the right FFmpeg process.
static ACTIVE_EXPORT: Mutex<Option<Arc<Mutex<ExportSlot>>>> = Mutex::new(None);
/// A cancel that arrived just before the export registered itself. It expires after a few
/// seconds, so it never aborts a later export.
static PENDING_CANCEL: Mutex<Option<Instant>> = Mutex::new(None);
const PENDING_CANCEL_WINDOW: Duration = Duration::from_secs(5);

#[derive(Default)]
struct ExportSlot {
    child: Option<Child>,
    cancelled: bool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Marks an export as running until dropped; dropping it also kills a still-running FFmpeg.
pub struct ExportGuard {
    slot: Arc<Mutex<ExportSlot>>,
}

pub fn begin_export() -> Result<ExportGuard> {
    let mut active = lock(&ACTIVE_EXPORT);
    if active.is_some() {
        return Err(AppError::ExportInProgress);
    }
    if lock(&PENDING_CANCEL)
        .take()
        .is_some_and(|requested| requested.elapsed() < PENDING_CANCEL_WINDOW)
    {
        return Err(AppError::ExportCancelled);
    }
    let slot = Arc::new(Mutex::new(ExportSlot::default()));
    *active = Some(Arc::clone(&slot));
    Ok(ExportGuard { slot })
}

impl Drop for ExportGuard {
    fn drop(&mut self) {
        if let Some(mut child) = lock(&self.slot).child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let mut active = lock(&ACTIVE_EXPORT);
        if active
            .as_ref()
            .is_some_and(|slot| Arc::ptr_eq(slot, &self.slot))
        {
            *active = None;
        }
    }
}

/// Compares files on disk, so another spelling of the source path can never become the
/// output and be deleted by the cleanup.
fn same_file(input: &Path, output: &Path) -> bool {
    let Ok(input) = fs::canonicalize(input) else {
        return false;
    };
    let output = match fs::canonicalize(output) {
        Ok(path) => path,
        Err(_) => match (output.parent(), output.file_name()) {
            (Some(parent), Some(name)) => {
                let parent = if parent.as_os_str().is_empty() {
                    Path::new(".")
                } else {
                    parent
                };
                match fs::canonicalize(parent) {
                    Ok(parent) => parent.join(name),
                    Err(_) => return false,
                }
            }
            _ => return false,
        },
    };
    if cfg!(windows) {
        input.to_string_lossy().to_lowercase() == output.to_string_lossy().to_lowercase()
    } else {
        input == output
    }
}

pub fn export_active() -> bool {
    lock(&ACTIVE_EXPORT).is_some()
}

/// Kills the running FFmpeg, if any, or drops an export that is still receiving its
/// overlay frames. The export then fails with `ExportCancelled`.
pub fn cancel_export() {
    if let Some(session) = lock(&SESSION).take() {
        lock(&session.guard.slot).cancelled = true;
        return;
    }
    let Some(slot) = lock(&ACTIVE_EXPORT).clone() else {
        *lock(&PENDING_CANCEL) = Some(Instant::now());
        return;
    };
    let mut slot = lock(&slot);
    slot.cancelled = true;
    if let Some(child) = slot.child.as_mut() {
        let _ = child.kill();
    }
}

/// Called when the app exits: kills FFmpeg and gives the export thread a moment to
/// delete its temporary and partial files before the process ends.
pub fn shutdown_export() {
    cancel_export();
    let deadline = Instant::now() + Duration::from_secs(3);
    while export_active() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(25));
    }
}

/// Size of the source video as FFmpeg decodes it (after applying its rotation), which is
/// the size the overlay frames must be rendered at.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayVideoInfo {
    pub width: u32,
    pub height: u32,
    pub duration: f64,
}

/// Shows overlay frame `frame` for `duration` seconds; segments run back to back from 0.
#[derive(Debug, Clone, Deserialize)]
pub struct OverlaySegment {
    pub frame: u32,
    pub duration: f64,
}

/// Most distinct overlay frames one export may upload (a 20 Hz log for over 13 hours).
const MAX_OVERLAY_FRAMES: u32 = 1_000_000;
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1A, b'\n'];

/// An export between begin and finish. Holds the export slot and deletes the overlay frames
/// in `directory` when dropped.
struct OverlaySession {
    guard: ExportGuard,
    directory: PathBuf,
    input: PathBuf,
    output: PathBuf,
    ffmpeg: PathBuf,
    info: VideoInfo,
}

impl Drop for OverlaySession {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.directory);
    }
}

static SESSION: Mutex<Option<OverlaySession>> = Mutex::new(None);

fn frame_name(index: u32) -> String {
    format!("frame-{index:06}.png")
}

/// Starts an export: claims the export slot, probes the source video and creates the folder
/// that receives the overlay frames.
pub fn begin_overlay_export(input: &Path, output: &Path) -> Result<OverlayVideoInfo> {
    let guard = begin_export()?;
    if !input.is_file() {
        return Err(AppError::Read(format!(
            "Video file does not exist: {}",
            input.display()
        )));
    }
    if same_file(input, output) {
        return Err(AppError::Write(
            "The output video must be different from the source video".into(),
        ));
    }
    let (ffmpeg, ffprobe) = encoder_binaries()?;
    let info = probe(input, &ffprobe)?;
    let directory = std::env::temp_dir().join(format!("astronav-overlay-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&directory).map_err(|error| AppError::Write(error.to_string()))?;
    let result = OverlayVideoInfo {
        width: info.width,
        height: info.height,
        duration: info.duration,
    };
    let session = OverlaySession {
        guard,
        directory,
        input: input.to_path_buf(),
        output: output.to_path_buf(),
        ffmpeg,
        info,
    };
    let mut slot = lock(&SESSION);
    // A cancel that came in while probing found no session to drop yet.
    if lock(&session.guard.slot).cancelled {
        return Err(AppError::ExportCancelled);
    }
    *slot = Some(session);
    Ok(result)
}

/// Stores one rendered overlay frame (a PNG at the video's size) for the running export.
pub fn write_overlay_frame(index: u32, png: &[u8]) -> Result<()> {
    let session = lock(&SESSION);
    let Some(session) = session.as_ref() else {
        return Err(AppError::ExportCancelled);
    };
    if index >= MAX_OVERLAY_FRAMES || !png.starts_with(&PNG_SIGNATURE) {
        return Err(AppError::VideoExport("Invalid overlay frame".into()));
    }
    fs::write(session.directory.join(frame_name(index)), png)
        .map_err(|error| AppError::Write(error.to_string()))
}

/// Drops an export that has not started encoding (the app could not render its frames).
pub fn abort_overlay_export() {
    drop(lock(&SESSION).take());
}

/// The concat-demuxer script that shows each frame for its segment's duration. The last
/// file is listed twice because the demuxer ignores the duration of the final entry.
fn overlay_concat_script(segments: &[OverlaySegment], directory: &Path) -> Result<String> {
    let mut script = String::from("ffconcat version 1.0\n");
    for segment in segments {
        if !segment.duration.is_finite() || segment.duration <= 0.0 {
            return Err(AppError::VideoExport("Invalid overlay timing".into()));
        }
        let name = frame_name(segment.frame);
        if !directory.join(&name).is_file() {
            return Err(AppError::VideoExport(format!(
                "Overlay frame {} is missing",
                segment.frame
            )));
        }
        script.push_str(&format!(
            "file '{name}'\nduration {:.6}\n",
            segment.duration
        ));
    }
    let last = segments
        .last()
        .ok_or_else(|| AppError::VideoExport("The overlay has no frames".into()))?;
    script.push_str(&format!("file '{}'\n", frame_name(last.frame)));
    Ok(script)
}

/// Lays the uploaded overlay frames over the source video and encodes the MP4.
pub fn finish_overlay_export(
    segments: &[OverlaySegment],
    progress: Option<Channel<ExportProgress>>,
) -> Result<()> {
    let session = lock(&SESSION).take().ok_or(AppError::ExportCancelled)?;
    let script = overlay_concat_script(segments, &session.directory)?;
    let script_name = "overlay.ffconcat";
    fs::write(session.directory.join(script_name), script)
        .map_err(|error| AppError::Write(error.to_string()))?;
    // A cancelled or failed export must not destroy the file it was going to replace.
    let extension = session.output.extension().unwrap_or_default();
    let partial = session.output.with_file_name(format!(
        "{}.{}",
        uuid::Uuid::new_v4(),
        extension.to_string_lossy()
    ));
    let info = &session.info;
    let mut command = background_command(&session.ffmpeg);
    // FFmpeg runs inside the frame folder so the concat script can name the frames by their
    // bare, ASCII-only file names whatever the temp path contains.
    command
        .current_dir(&session.directory)
        .args(["-y", "-progress", "pipe:1", "-nostats", "-i"])
        .arg(&session.input)
        .args(["-f", "concat", "-safe", "0", "-i", script_name])
        .arg("-filter_complex")
        .arg(format!(
            "[1:v]scale={}:{},format=rgba[overlay];[0:v][overlay]overlay=0:0:eof_action=repeat:format=auto,format=yuv420p[video]",
            info.width, info.height
        ))
        .args([
            "-map", "[video]", "-map", "0:a?", "-c:v", "libx264", "-preset", "slow", "-crf",
            "16", "-r",
        ])
        .arg(format_fps(info.fps))
        .args(audio_codec_args(info))
        .args(["-movflags", "+faststart"])
        .arg(&partial);
    let result = run_ffmpeg(command, info.duration, progress, &session.guard.slot).and_then(|()| {
        fs::rename(&partial, &session.output).map_err(|error| AppError::Write(error.to_string()))
    });
    if result.is_err() {
        let _ = fs::remove_file(&partial);
    }
    result
}

fn run_ffmpeg(
    mut command: Command,
    duration: f64,
    progress: Option<Channel<ExportProgress>>,
    slot: &Mutex<ExportSlot>,
) -> Result<()> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    if lock(slot).cancelled {
        return Err(AppError::ExportCancelled);
    }
    if let Some(channel) = &progress {
        let _ = channel.send(ExportProgress {
            phase: "starting".into(),
            percent: 0.0,
        });
    }
    let mut child = command
        .spawn()
        .map_err(|error| ffmpeg_error(error.to_string()))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    {
        let mut slot = lock(slot);
        if slot.cancelled {
            let _ = child.kill();
        }
        slot.child = Some(child);
    }
    let (Some(stdout), Some(mut stderr)) = (stdout, stderr) else {
        if let Some(mut child) = lock(slot).child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        return Err(AppError::VideoExport("Could not read FFmpeg output".into()));
    };
    let progress_reader = std::thread::spawn({
        let progress = progress.clone();
        move || {
            for line in BufReader::new(stdout)
                .lines()
                .map_while(std::result::Result::ok)
            {
                if let Some(value) = line
                    .strip_prefix("out_time_ms=")
                    .and_then(|value| value.parse::<f64>().ok())
                    && let Some(channel) = &progress
                {
                    let percent = if duration > 0.0 {
                        (value / 1_000_000.0 / duration * 100.0).clamp(0.0, 99.0)
                    } else {
                        0.0
                    };
                    let _ = channel.send(ExportProgress {
                        phase: "encoding".into(),
                        percent,
                    });
                }
            }
        }
    });
    let reader = std::thread::spawn(move || {
        let mut output = Vec::new();
        let _ = stderr.read_to_end(&mut output);
        output
    });
    // Poll instead of blocking in wait() so cancel_export can lock the slot and kill
    // the child while the export is running.
    let status = loop {
        {
            let mut slot = lock(slot);
            let Some(child) = slot.child.as_mut() else {
                break None;
            };
            match child.try_wait() {
                Ok(Some(status)) => break Some(Ok(status)),
                Ok(None) => {}
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Some(Err(error));
                }
            }
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let cancelled = {
        let mut slot = lock(slot);
        slot.child = None;
        slot.cancelled
    };
    let diagnostics = reader.join().unwrap_or_default();
    let _ = progress_reader.join();
    if cancelled {
        return Err(AppError::ExportCancelled);
    }
    let status = status
        .ok_or_else(|| AppError::VideoExport("FFmpeg was stopped".into()))?
        .map_err(|error| ffmpeg_error(error.to_string()))?;
    if status.success() {
        if let Some(channel) = progress {
            let _ = channel.send(ExportProgress {
                phase: "complete".into(),
                percent: 100.0,
            });
        }
        Ok(())
    } else {
        Err(ffmpeg_error(
            String::from_utf8_lossy(&diagnostics).trim().to_string(),
        ))
    }
}

fn encoder_binaries() -> Result<(PathBuf, PathBuf)> {
    let mut directories = Vec::new();
    if let Ok(executable) = std::env::current_exe()
        && let Some(parent) = executable.parent()
    {
        directories.push(parent.join("resources").join("ffmpeg").join("bin"));
        directories.push(parent.join("ffmpeg").join("bin"));
    }
    if let Some(directory) = std::env::var_os("ASTRONAV_FFMPEG_DIR") {
        directories.push(PathBuf::from(directory));
    }
    if cfg!(windows) {
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            directories.push(PathBuf::from(program_files).join("FFmpeg\\bin"));
        }
        if let Some(program_files) = std::env::var_os("ProgramFiles(x86)") {
            directories.push(PathBuf::from(program_files).join("FFmpeg\\bin"));
        }
        directories.extend([
            PathBuf::from(r"C:\ffmpeg\bin"),
            PathBuf::from(r"C:\ProgramData\chocolatey\bin"),
            PathBuf::from(r"C:\Users\Public\scoop\shims"),
        ]);
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            let winget_packages = PathBuf::from(local_app_data).join("Microsoft\\WinGet\\Packages");
            if let Ok(packages) = fs::read_dir(winget_packages) {
                for package in packages.flatten().filter(|entry| {
                    entry
                        .file_name()
                        .to_string_lossy()
                        .starts_with("Gyan.FFmpeg")
                }) {
                    if let Ok(releases) = fs::read_dir(package.path()) {
                        for release in releases.flatten() {
                            directories.push(release.path().join("bin"));
                        }
                    }
                }
            }
        }
    }
    let names = if cfg!(windows) {
        ("ffmpeg.exe", "ffprobe.exe")
    } else {
        ("ffmpeg", "ffprobe")
    };
    for directory in directories {
        let ffmpeg = directory.join(names.0);
        let ffprobe = directory.join(names.1);
        if ffmpeg.is_file() && ffprobe.is_file() {
            return Ok((ffmpeg, ffprobe));
        }
    }
    let ffmpeg = PathBuf::from(names.0);
    let ffprobe = PathBuf::from(names.1);
    let available = background_command(&ffmpeg).arg("-version").output().is_ok()
        && background_command(&ffprobe)
            .arg("-version")
            .output()
            .is_ok();
    if available {
        Ok((ffmpeg, ffprobe))
    } else {
        Err(AppError::VideoEncoderMissing)
    }
}

fn probe(input: &Path, ffprobe: &Path) -> Result<VideoInfo> {
    let output = background_command(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,r_frame_rate,duration",
            "-of",
            "csv=p=0",
        ])
        .arg(input)
        .output()
        .map_err(|error| ffmpeg_error(error.to_string()))?;
    if !output.status.success() {
        return Err(ffmpeg_error(
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let fields: Vec<_> = stdout.trim().split(',').collect();
    if fields.len() != 4 {
        return Err(ffmpeg_error(
            "Could not read source video dimensions and frame rate".into(),
        ));
    }
    let width = fields[0]
        .parse()
        .map_err(|_| ffmpeg_error("Invalid source video width".into()))?;
    let height = fields[1]
        .parse()
        .map_err(|_| ffmpeg_error("Invalid source video height".into()))?;
    let fps = parse_ratio(fields[2])
        .ok_or_else(|| ffmpeg_error("Invalid source video frame rate".into()))?;
    let duration = fields[3]
        .parse()
        .ok()
        .filter(|value: &f64| *value > 0.0)
        .or_else(|| probe_format_duration(input, ffprobe))
        .unwrap_or(0.0);
    let audio_codec = probe_audio_codec(input, ffprobe);
    // FFmpeg rotates portrait phone videos upright while decoding, so a 90/270 degree
    // rotation swaps the size the overlay frames have to match.
    let (width, height) = if probe_rotation(input, ffprobe).rem_euclid(180) == 90 {
        (height, width)
    } else {
        (width, height)
    };
    Ok(VideoInfo {
        width,
        height,
        fps,
        duration,
        audio_codec,
    })
}

// MP4 cannot hold every audio codec (such as Opus from .webm), and copying one would fail
// the whole export.
fn probe_audio_codec(input: &Path, ffprobe: &Path) -> Option<String> {
    let output = background_command(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=codec_name",
            "-of",
            "csv=p=0",
        ])
        .arg(input)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let codec = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!codec.is_empty()).then_some(codec)
}

/// Display rotation of the first video stream in degrees (display matrix or legacy tag), or 0.
fn probe_rotation(input: &Path, ffprobe: &Path) -> i64 {
    let Ok(output) = background_command(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream_side_data=rotation:stream_tags=rotate",
            "-of",
            "default=nw=1:nk=1",
        ])
        .arg(input)
        .output()
    else {
        return 0;
    };
    parse_rotation(&String::from_utf8_lossy(&output.stdout))
}

fn parse_rotation(output: &str) -> i64 {
    output
        .lines()
        .find_map(|line| line.trim().parse::<f64>().ok())
        .map_or(0, |degrees| degrees.round() as i64)
}

fn audio_codec_args(info: &VideoInfo) -> [&'static str; 2] {
    match &info.audio_codec {
        Some(codec) if MP4_COMPATIBLE_AUDIO_CODECS.contains(&codec.as_str()) => ["-c:a", "copy"],
        Some(_) => ["-c:a", "aac"],
        None => ["-c:a", "copy"],
    }
}

// Some .webm and .mkv files only report a duration for the whole file; without it the
// progress stays at 0%.
fn probe_format_duration(input: &Path, ffprobe: &Path) -> Option<f64> {
    let output = background_command(ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
        ])
        .arg(input)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse()
        .ok()
        .filter(|value: &f64| *value > 0.0)
}

fn parse_ratio(value: &str) -> Option<f64> {
    let mut parts = value.split('/');
    let numerator: f64 = parts.next()?.parse().ok()?;
    let denominator: f64 = parts.next().unwrap_or("1").parse().ok()?;
    (denominator > 0.0).then_some(numerator / denominator)
}

fn format_fps(fps: f64) -> String {
    format!("{fps:.6}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_string()
}

/// Whether the WebView can decode this stream without extra codec packs. HEVC, ProRes and
/// 10-bit H.264 need them.
fn webview_playable(codec: &str, pix_fmt: &str) -> bool {
    match codec {
        "h264" => matches!(pix_fmt, "yuv420p" | "yuvj420p" | ""),
        "vp8" | "vp9" | "av1" => true,
        _ => false,
    }
}

fn probe_video_codec(input: &Path, ffprobe: &Path) -> Option<(String, String)> {
    let output = background_command(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,pix_fmt",
            "-of",
            "csv=p=0",
        ])
        .arg(input)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut fields = stdout.trim().split(',');
    let codec = fields.next()?.trim().to_string();
    let pix_fmt = fields.next().unwrap_or("").trim().to_string();
    (!codec.is_empty()).then_some((codec, pix_fmt))
}

fn preview_cache_name(input: &Path) -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    input.hash(&mut hasher);
    if let Ok(metadata) = fs::metadata(input) {
        metadata.len().hash(&mut hasher);
        if let Ok(modified) = metadata.modified() {
            modified.hash(&mut hasher);
        }
    }
    format!("preview-{:016x}.mp4", hasher.finish())
}

/// Returns the file the preview should play: the original, or an H.264 copy with the same
/// timestamps. Without FFmpeg it returns the original.
pub fn preview_source(input: &Path, cache_dir: &Path) -> Result<PathBuf> {
    let Ok((ffmpeg, ffprobe)) = encoder_binaries() else {
        return Ok(input.to_path_buf());
    };
    let Some((codec, pix_fmt)) = probe_video_codec(input, &ffprobe) else {
        return Ok(input.to_path_buf());
    };
    if webview_playable(&codec, &pix_fmt) {
        return Ok(input.to_path_buf());
    }
    fs::create_dir_all(cache_dir).map_err(|error| AppError::Write(error.to_string()))?;
    let name = preview_cache_name(input);
    let proxy = cache_dir.join(&name);
    if proxy.is_file() {
        return Ok(proxy);
    }
    // Only keep the proxy for the video currently being worked on.
    if let Ok(entries) = fs::read_dir(cache_dir) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with("preview-") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    let partial = cache_dir.join(format!("{name}.part"));
    let output = background_command(ffmpeg)
        .args(["-hide_banner", "-nostdin", "-y", "-i"])
        .arg(input)
        .args([
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            // Preview only: cap the short side at 1080 px to keep transcoding fast.
            "-vf",
            "scale='if(gte(iw,ih),-2,min(1080,iw))':'if(gte(iw,ih),min(1080,ih),-2)'",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
        ])
        .arg(&partial)
        .stdout(Stdio::null())
        .output()
        .map_err(|error| ffmpeg_error(error.to_string()))?;
    if !output.status.success() {
        let _ = fs::remove_file(&partial);
        return Err(ffmpeg_error(
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }
    fs::rename(&partial, &proxy).map_err(|error| AppError::Write(error.to_string()))?;
    Ok(proxy)
}

fn ffmpeg_error(details: String) -> AppError {
    if details.contains("program not found") || details.contains("os error 2") {
        AppError::VideoEncoderMissing
    } else {
        let summary = details
            .lines()
            .filter(|line| {
                let line = line.to_ascii_lowercase();
                line.contains("error")
                    || line.contains("invalid")
                    || line.contains("unable")
                    || line.contains("no option")
                    || line.contains("could not")
            })
            .take(8)
            .collect::<Vec<_>>()
            .join(" ");
        AppError::VideoExport(if summary.is_empty() {
            "FFmpeg could not export the video".into()
        } else {
            summary
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{
        OverlaySegment, SESSION, VideoInfo, abort_overlay_export, begin_export,
        begin_overlay_export, cancel_export, encoder_binaries, export_active,
        finish_overlay_export, lock, overlay_concat_script, parse_ratio, parse_rotation,
        write_overlay_frame,
    };
    use crate::error::AppError;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    /// Tests that use the process-wide export slot must not overlap.
    static EXPORT_SLOT_TESTS: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn generate(ffmpeg: &Path, source: &str, output: &Path) {
        let mut command = Command::new(ffmpeg);
        command.args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", source]);
        if output
            .extension()
            .is_some_and(|extension| extension == "png")
        {
            command.args(["-frames:v", "1"]);
        }
        let result = command.arg(output).output().unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
    }

    /// A transparent and a half-transparent red overlay frame, rendered by FFmpeg as PNG.
    fn frames(ffmpeg: &Path, directory: &Path) -> (Vec<u8>, Vec<u8>) {
        let empty = directory.join("empty.png");
        let red = directory.join("red.png");
        generate(ffmpeg, "color=c=black@0.0:s=320x240,format=rgba", &empty);
        generate(ffmpeg, "color=c=red@0.5:s=320x240,format=rgba", &red);
        (std::fs::read(empty).unwrap(), std::fs::read(red).unwrap())
    }

    fn session_directory() -> Option<PathBuf> {
        lock(&SESSION)
            .as_ref()
            .map(|session| session.directory.clone())
    }

    #[test]
    fn only_webview_decodable_codecs_skip_the_preview_proxy() {
        assert!(super::webview_playable("h264", "yuv420p"));
        assert!(super::webview_playable("vp9", "yuv420p10le"));
        assert!(super::webview_playable("av1", "yuv420p"));
        assert!(!super::webview_playable("hevc", "yuv420p"));
        assert!(!super::webview_playable("h264", "yuv420p10le"));
        assert!(!super::webview_playable("prores", "yuv422p10le"));
    }

    #[test]
    fn only_one_export_runs_at_a_time() {
        let _serial = lock(&EXPORT_SLOT_TESTS);
        let first = begin_export().unwrap();
        assert!(export_active());
        assert!(matches!(begin_export(), Err(AppError::ExportInProgress)));
        cancel_export();
        assert!(lock(&first.slot).cancelled);
        drop(first);
        assert!(!export_active());
        // A cancel that arrives before the export registers aborts that export once.
        cancel_export();
        assert!(matches!(begin_export(), Err(AppError::ExportCancelled)));
        drop(begin_export().unwrap());
    }

    #[test]
    fn exports_overlay_frames_onto_the_video_in_a_folder_with_an_apostrophe() {
        let _serial = lock(&EXPORT_SLOT_TESTS);
        let Ok((ffmpeg, _)) = encoder_binaries() else {
            return;
        };
        let directory = tempfile::tempdir().unwrap();
        let workdir = directory.path().join("O'Brien's Flights");
        std::fs::create_dir_all(&workdir).unwrap();
        let input = workdir.join("source.mp4");
        generate(&ffmpeg, "color=c=black:s=320x240:r=10:d=2", &input);
        let (empty, red) = frames(&ffmpeg, directory.path());
        let output = workdir.join("out.mp4");

        let info = begin_overlay_export(&input, &output).unwrap();
        assert_eq!((info.width, info.height), (320, 240));
        let frames_dir = session_directory().unwrap();
        write_overlay_frame(0, &empty).unwrap();
        write_overlay_frame(1, &red).unwrap();
        let segments = [
            OverlaySegment {
                frame: 0,
                duration: 1.0,
            },
            OverlaySegment {
                frame: 1,
                duration: 1.0,
            },
        ];
        let result = finish_overlay_export(&segments, None);
        assert!(result.is_ok(), "export failed: {result:?}");
        assert!(output.is_file());
        assert!(!frames_dir.exists(), "overlay frames were left behind");
        assert!(!export_active());

        // The first second stays black, the second shows the red overlay.
        let pixel = |time: &str| {
            Command::new(&ffmpeg)
                .args(["-loglevel", "error", "-ss", time, "-i"])
                .arg(&output)
                .args([
                    "-frames:v",
                    "1",
                    "-vf",
                    "crop=2:2:160:120",
                    "-f",
                    "rawvideo",
                    "-pix_fmt",
                    "rgb24",
                    "-",
                ])
                .output()
                .unwrap()
                .stdout
        };
        let before = pixel("0.5");
        let after = pixel("1.5");
        assert!(before[0] < 30, "{before:?}");
        assert!(after[0] > 90 && after[1] < 40, "{after:?}");
    }

    #[test]
    fn cancelling_while_frames_upload_frees_the_slot_and_deletes_the_frames() {
        let _serial = lock(&EXPORT_SLOT_TESTS);
        let Ok((ffmpeg, _)) = encoder_binaries() else {
            return;
        };
        let directory = tempfile::tempdir().unwrap();
        let input = directory.path().join("source.mp4");
        generate(&ffmpeg, "color=c=black:s=320x240:r=10:d=1", &input);
        let (empty, _) = frames(&ffmpeg, directory.path());
        begin_overlay_export(&input, &directory.path().join("out.mp4")).unwrap();
        let frames_dir = session_directory().unwrap();
        write_overlay_frame(0, &empty).unwrap();
        cancel_export();
        assert!(!export_active());
        assert!(!frames_dir.exists());
        assert!(matches!(
            write_overlay_frame(1, &empty),
            Err(AppError::ExportCancelled)
        ));
        assert!(matches!(
            finish_overlay_export(
                &[OverlaySegment {
                    frame: 0,
                    duration: 1.0
                }],
                None
            ),
            Err(AppError::ExportCancelled)
        ));
        // The cancel was used up by the export it stopped; the next export can start at once.
        begin_overlay_export(&input, &directory.path().join("out.mp4")).unwrap();
        abort_overlay_export();
        assert!(!export_active());
    }

    #[test]
    fn cancelled_encoding_keeps_the_earlier_file_and_leaves_no_partial_one() {
        let _serial = lock(&EXPORT_SLOT_TESTS);
        let Ok((ffmpeg, _)) = encoder_binaries() else {
            return;
        };
        let directory = tempfile::tempdir().unwrap();
        let input = directory.path().join("source.mp4");
        generate(&ffmpeg, "testsrc=s=1280x720:r=30:d=60", &input);
        let png_dir = tempfile::tempdir().unwrap();
        let empty = png_dir.path().join("empty.png");
        generate(&ffmpeg, "color=c=black@0.0:s=1280x720,format=rgba", &empty);
        let output = directory.path().join("out.mp4");
        std::fs::write(&output, b"earlier export").unwrap();
        let files = || std::fs::read_dir(directory.path()).unwrap().count();
        begin_overlay_export(&input, &output).unwrap();
        let frames_dir = session_directory().unwrap();
        write_overlay_frame(0, &std::fs::read(empty).unwrap()).unwrap();
        let result = std::thread::scope(|scope| {
            let worker = scope.spawn(|| {
                finish_overlay_export(
                    &[OverlaySegment {
                        frame: 0,
                        duration: 60.0,
                    }],
                    None,
                )
            });
            for _ in 0..500 {
                if files() > 2 || worker.is_finished() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
            cancel_export();
            worker.join().unwrap()
        });
        assert!(
            matches!(result, Err(AppError::ExportCancelled)),
            "{result:?}"
        );
        assert_eq!(std::fs::read(&output).unwrap(), b"earlier export");
        assert_eq!(files(), 2);
        assert!(!frames_dir.exists());
        assert!(!export_active());
    }

    #[test]
    fn rejects_frames_that_are_not_png() {
        let _serial = lock(&EXPORT_SLOT_TESTS);
        let Ok((ffmpeg, _)) = encoder_binaries() else {
            return;
        };
        let directory = tempfile::tempdir().unwrap();
        let input = directory.path().join("source.mp4");
        generate(&ffmpeg, "color=c=black:s=320x240:r=10:d=1", &input);
        begin_overlay_export(&input, &directory.path().join("out.mp4")).unwrap();
        assert!(matches!(
            write_overlay_frame(0, b"not a png"),
            Err(AppError::VideoExport(_))
        ));
        abort_overlay_export();
        assert!(!export_active());
    }

    #[test]
    fn concat_script_repeats_the_last_frame_and_checks_every_frame() {
        let directory = tempfile::tempdir().unwrap();
        std::fs::write(directory.path().join("frame-000000.png"), b"x").unwrap();
        std::fs::write(directory.path().join("frame-000003.png"), b"x").unwrap();
        let segments = [
            OverlaySegment {
                frame: 0,
                duration: 1.5,
            },
            OverlaySegment {
                frame: 3,
                duration: 0.05,
            },
            OverlaySegment {
                frame: 0,
                duration: 0.1,
            },
        ];
        assert_eq!(
            overlay_concat_script(&segments, directory.path()).unwrap(),
            "ffconcat version 1.0\nfile 'frame-000000.png'\nduration 1.500000\nfile 'frame-000003.png'\nduration 0.050000\nfile 'frame-000000.png'\nduration 0.100000\nfile 'frame-000000.png'\n"
        );
        let missing = [OverlaySegment {
            frame: 7,
            duration: 1.0,
        }];
        assert!(overlay_concat_script(&missing, directory.path()).is_err());
        let invalid = [OverlaySegment {
            frame: 0,
            duration: f64::NAN,
        }];
        assert!(overlay_concat_script(&invalid, directory.path()).is_err());
        assert!(overlay_concat_script(&[], directory.path()).is_err());
    }

    #[test]
    fn reads_the_display_rotation() {
        assert_eq!(parse_rotation("-90\n"), -90);
        assert_eq!(parse_rotation("\n90.000000\n"), 90);
        assert_eq!(parse_rotation(""), 0);
        assert_eq!(parse_rotation("-90\n").rem_euclid(180), 90);
    }

    #[test]
    fn source_is_detected_under_another_spelling() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("Launch.mp4");
        std::fs::write(&source, b"video").unwrap();
        let respelled = PathBuf::from(
            source
                .to_string_lossy()
                .replace(std::path::MAIN_SEPARATOR, "/"),
        );
        assert!(super::same_file(&source, &respelled));
        if cfg!(windows) {
            assert!(super::same_file(
                &source,
                &directory.path().join("launch.MP4")
            ));
        }
        assert!(!super::same_file(
            &source,
            &directory.path().join("Launch-overlay.mp4")
        ));
    }

    #[test]
    fn parses_fractional_frame_rate() {
        assert_eq!(parse_ratio("30000/1001"), Some(29.97002997002997));
    }

    #[test]
    fn keeps_mp4_compatible_audio_and_transcodes_the_rest() {
        let info = |codec: Option<&str>| VideoInfo {
            width: 1,
            height: 1,
            fps: 1.0,
            duration: 1.0,
            audio_codec: codec.map(String::from),
        };
        assert_eq!(super::audio_codec_args(&info(None)), ["-c:a", "copy"]);
        assert_eq!(
            super::audio_codec_args(&info(Some("aac"))),
            ["-c:a", "copy"]
        );
        assert_eq!(
            super::audio_codec_args(&info(Some("opus"))),
            ["-c:a", "aac"]
        );
    }
}

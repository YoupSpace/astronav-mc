//! Reads the Linux mount table and keeps only local FAT-style volumes.
//! Network and FUSE mounts can block for a long time when their server is gone.
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]
use std::path::PathBuf;

/// `fuseblk` is left out on purpose: a hung FUSE daemon blocks probing, and every
/// supported kernel has its own exFAT driver.
const REMOVABLE_FS_TYPES: &[&str] = &["vfat", "msdos", "exfat"];

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Mount {
    pub path: PathBuf,
    pub fs_type: String,
    /// The mounted device, for example `/dev/sdb1`.
    pub source: String,
}

/// Line format: `36 35 98:0 /mnt1 /mnt2 rw,noatime master:1 - ext3 /dev/root rw`.
/// The number of fields before the `-` separator varies.
pub(crate) fn parse_mountinfo(text: &str) -> Vec<Mount> {
    text.lines()
        .filter_map(|line| {
            let mut fields = line.split(' ');
            let mount_point = fields.nth(4)?;
            let mut tail = fields.skip_while(|field| *field != "-").skip(1);
            let fs_type = tail.next()?;
            let source = tail.next().unwrap_or_default();
            Some(Mount {
                path: PathBuf::from(unescape(mount_point)),
                fs_type: fs_type.to_owned(),
                source: unescape(source),
            })
        })
        .collect()
}

pub(crate) fn is_removable_fs(fs_type: &str) -> bool {
    REMOVABLE_FS_TYPES.contains(&fs_type)
}

/// The kernel writes space, tab, newline and backslash in paths as three-digit
/// octal escapes, e.g. `/media/user/NANO\040DRIVE`.
fn unescape(field: &str) -> String {
    let bytes = field.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 4 <= bytes.len() {
            let digits = &bytes[i + 1..i + 4];
            let value = std::str::from_utf8(digits)
                .ok()
                .filter(|digits| digits.bytes().all(|b| (b'0'..=b'7').contains(&b)))
                .and_then(|digits| u8::from_str_radix(digits, 8).ok());
            if let Some(value) = value {
                out.push(value);
                i += 4;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The device mounted at `path`, such as `/dev/sdb1`.
#[cfg(target_os = "linux")]
pub(crate) fn mount_source(path: &std::path::Path) -> Option<String> {
    let bytes = std::fs::read("/proc/self/mountinfo").ok()?;
    parse_mountinfo(&String::from_utf8_lossy(&bytes))
        .into_iter()
        .rev() // the last entry for a path is the one on top
        .find(|mount| mount.path == path && is_removable_fs(&mount.fs_type))
        .map(|mount| mount.source)
}

/// Sorted, so two snapshots compare equal when nothing changed.
#[cfg(target_os = "linux")]
pub(crate) fn removable_mounts() -> Vec<PathBuf> {
    // Mount paths are raw bytes, so one non-UTF-8 path must not hide every mount.
    let text = match std::fs::read("/proc/self/mountinfo") {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(error) => {
            tracing::warn!(%error, "could not read /proc/self/mountinfo");
            return Vec::new();
        }
    };
    let mut paths: Vec<PathBuf> = parse_mountinfo(&text)
        .into_iter()
        .filter(|mount| is_removable_fs(&mount.fs_type))
        .map(|mount| mount.path)
        .collect();
    paths.sort();
    paths.dedup();
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\
22 1 259:2 / / rw,relatime shared:1 - ext4 /dev/nvme0n1p2 rw
24 22 259:1 / /boot/efi rw,relatime shared:2 - vfat /dev/nvme0n1p1 rw,fmask=0077
61 22 0:52 / /mnt/share rw,relatime shared:30 - nfs4 server:/export rw,vers=4.2
70 22 0:60 / /home/user/remote rw,nosuid shared:33 - fuse.sshfs user@host:/ rw
88 22 8:17 / /media/user/NANO\\040DRIVE rw,nosuid,nodev,relatime shared:40 master:7 - vfat /dev/sdb1 rw,uid=1000
90 22 8:33 / /run/media/user/EXFAT rw,nosuid,nodev shared:41 - exfat /dev/sdc1 rw
";

    #[test]
    fn parses_mount_point_and_type_with_optional_fields() {
        let mounts = parse_mountinfo(SAMPLE);
        assert_eq!(mounts.len(), 6);
        assert_eq!(
            mounts[4],
            Mount {
                path: PathBuf::from("/media/user/NANO DRIVE"),
                fs_type: "vfat".into(),
                source: "/dev/sdb1".into(),
            }
        );
    }

    #[test]
    fn keeps_only_local_removable_file_systems() {
        let kept: Vec<PathBuf> = parse_mountinfo(SAMPLE)
            .into_iter()
            .filter(|mount| is_removable_fs(&mount.fs_type))
            .map(|mount| mount.path)
            .collect();
        assert_eq!(
            kept,
            [
                PathBuf::from("/boot/efi"),
                PathBuf::from("/media/user/NANO DRIVE"),
                PathBuf::from("/run/media/user/EXFAT"),
            ]
        );
    }

    #[test]
    fn unescapes_octal_sequences() {
        assert_eq!(unescape(r"/a\040b\011c\134d"), "/a b\tc\\d");
        assert_eq!(unescape(r"/trailing\04"), r"/trailing\04");
        assert_eq!(unescape("/plain"), "/plain");
    }

    #[test]
    fn skips_malformed_lines() {
        assert!(parse_mountinfo("garbage\n1 2 3\n").is_empty());
    }
}

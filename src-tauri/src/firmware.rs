//! AstroNav Nano firmware releases. The download URL and checksum come only from the pinned
//! repository; the webview just names the version the user accepted.
use crate::error::{AppError, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::time::Duration;

const RELEASE_API: &str = "https://api.github.com/repos/YoupSpace/AstroNav-Nano/releases/latest";
const DOWNLOAD_PREFIX: &str = "https://github.com/YoupSpace/AstroNav-Nano/releases/download/";

const UF2_MAGIC_START0: u32 = 0x0A32_4655;
const UF2_MAGIC_START1: u32 = 0x9E5D_5157;
const UF2_MAGIC_END: u32 = 0x0AB1_6F30;
const UF2_FLAG_NOT_MAIN_FLASH: u32 = 0x0000_0001;
const UF2_FLAG_FAMILY_ID: u32 = 0x0000_2000;
/// RP2350 absolute, ARM secure, RISC-V and ARM non-secure family IDs.
const RP2350_FAMILIES: [u32; 4] = [0xe48b_ff57, 0xe48b_ff59, 0xe48b_ff5a, 0xe48b_ff5b];

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<ReleaseAsset>,
}
#[derive(Deserialize)]
struct ReleaseAsset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
}

struct Firmware {
    version: String,
    url: String,
    sha256: String,
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent("AstroNav-Mission-Control")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|error| {
            AppError::DeviceUpdate(format!("could not prepare firmware download: {error}"))
        })
}

fn http_error(what: &str, status: reqwest::StatusCode) -> AppError {
    let message = format!("{what} failed with HTTP {status}");
    if status.is_client_error()
        && status != reqwest::StatusCode::TOO_MANY_REQUESTS
        && status != reqwest::StatusCode::REQUEST_TIMEOUT
    {
        AppError::DeviceUpdateRejected(message)
    } else {
        AppError::DeviceUpdate(message)
    }
}

fn release_version(tag: &str) -> Option<String> {
    let version = tag
        .strip_prefix('v')
        .or_else(|| tag.strip_prefix('V'))
        .unwrap_or(tag);
    let parts: Vec<_> = version.split('.').collect();
    (parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit())))
    .then(|| version.to_owned())
}

async fn latest(client: &reqwest::Client) -> Result<Option<Firmware>> {
    let response = client
        .get(RELEASE_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| {
            AppError::DeviceUpdate(format!("firmware release check failed: {error}"))
        })?;
    if !response.status().is_success() {
        return Err(http_error("firmware release check", response.status()));
    }
    let body = response.bytes().await.map_err(|error| {
        AppError::DeviceUpdate(format!("firmware release check failed: {error}"))
    })?;
    let release: Release = serde_json::from_slice(&body).map_err(|error| {
        AppError::DeviceUpdateRejected(format!("the firmware release could not be read: {error}"))
    })?;
    let Some(version) = release_version(&release.tag_name) else {
        return Ok(None);
    };
    let asset = release.assets.into_iter().find_map(|asset| {
        let sha256 = asset
            .digest
            .as_deref()?
            .strip_prefix("sha256:")?
            .to_ascii_lowercase();
        let usable = asset.name.to_ascii_lowercase().ends_with(".uf2")
            && asset.browser_download_url.starts_with(DOWNLOAD_PREFIX)
            && sha256.len() == 64
            && sha256.bytes().all(|b| b.is_ascii_hexdigit());
        usable.then_some((asset.browser_download_url, sha256))
    });
    Ok(asset.map(|(url, sha256)| Firmware {
        version,
        url,
        sha256,
    }))
}

/// The newest released firmware version that has a verifiable UF2 asset.
pub async fn latest_version() -> Result<Option<String>> {
    Ok(latest(&client()?).await?.map(|firmware| firmware.version))
}

/// Downloads and verifies the firmware for `version`. Nothing on the device is
/// touched until this has succeeded.
pub async fn download(version: &str) -> Result<Vec<u8>> {
    let client = client()?;
    let firmware = latest(&client).await?.ok_or_else(|| {
        AppError::DeviceUpdateRejected("the latest release has no verifiable firmware image".into())
    })?;
    if firmware.version != version {
        return Err(AppError::DeviceUpdate(format!(
            "firmware {} was published since the update check; check again to install it",
            firmware.version
        )));
    }
    let response =
        client.get(&firmware.url).send().await.map_err(|error| {
            AppError::DeviceUpdate(format!("firmware download failed: {error}"))
        })?;
    if !response.status().is_success() {
        return Err(http_error("firmware download", response.status()));
    }
    let image = response
        .bytes()
        .await
        .map_err(|error| AppError::DeviceUpdate(format!("firmware download failed: {error}")))?;
    tracing::info!(version, bytes = image.len(), "device firmware downloaded");
    verify(&image, &firmware.sha256)?;
    Ok(image.to_vec())
}

fn word(block: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes(block[offset..offset + 4].try_into().unwrap())
}

/// Checks the release checksum and that every block is a UF2 block for the RP2350.
fn verify(image: &[u8], expected_sha256: &str) -> Result<()> {
    if hex::encode(Sha256::digest(image)) != expected_sha256 {
        return Err(AppError::DeviceUpdateRejected(
            "the downloaded firmware checksum did not match the release".into(),
        ));
    }
    if image.is_empty() || !image.len().is_multiple_of(512) {
        return Err(AppError::DeviceUpdateRejected(
            "the release asset is not a valid UF2 firmware image".into(),
        ));
    }
    let mut flash_blocks = 0;
    for block in image.as_chunks::<512>().0 {
        if word(block, 0) != UF2_MAGIC_START0
            || word(block, 4) != UF2_MAGIC_START1
            || word(block, 508) != UF2_MAGIC_END
        {
            return Err(AppError::DeviceUpdateRejected(
                "the release asset is not a valid UF2 firmware image".into(),
            ));
        }
        let flags = word(block, 8);
        if flags & UF2_FLAG_NOT_MAIN_FLASH != 0 {
            continue;
        }
        if flags & UF2_FLAG_FAMILY_ID == 0 || !RP2350_FAMILIES.contains(&word(block, 28)) {
            return Err(AppError::DeviceUpdateRejected(
                "the release asset is not RP2350 firmware".into(),
            ));
        }
        flash_blocks += 1;
    }
    if flash_blocks == 0 {
        return Err(AppError::DeviceUpdateRejected(
            "the release asset contains no firmware".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(flags: u32, family: u32) -> Vec<u8> {
        let mut block = vec![0u8; 512];
        block[0..4].copy_from_slice(&UF2_MAGIC_START0.to_le_bytes());
        block[4..8].copy_from_slice(&UF2_MAGIC_START1.to_le_bytes());
        block[8..12].copy_from_slice(&flags.to_le_bytes());
        block[28..32].copy_from_slice(&family.to_le_bytes());
        block[508..512].copy_from_slice(&UF2_MAGIC_END.to_le_bytes());
        block
    }
    fn sha(image: &[u8]) -> String {
        hex::encode(Sha256::digest(image))
    }

    #[test]
    fn accepts_rp2350_image() {
        let image = [
            block(UF2_FLAG_FAMILY_ID, 0xe48b_ff59),
            block(UF2_FLAG_FAMILY_ID, 0xe48b_ff59),
        ]
        .concat();
        assert!(verify(&image, &sha(&image)).is_ok());
    }

    #[test]
    fn rejects_checksum_mismatch_as_permanent() {
        let image = block(UF2_FLAG_FAMILY_ID, 0xe48b_ff59);
        let error = verify(&image, &"0".repeat(64)).unwrap_err();
        assert!(matches!(error, AppError::DeviceUpdateRejected(_)));
        assert!(!error.retryable());
    }

    #[test]
    fn rejects_rp2040_image() {
        let image = block(UF2_FLAG_FAMILY_ID, 0xe48b_ff56);
        assert!(matches!(
            verify(&image, &sha(&image)),
            Err(AppError::DeviceUpdateRejected(_))
        ));
    }

    #[test]
    fn rejects_corrupt_later_block() {
        let mut image = [
            block(UF2_FLAG_FAMILY_ID, 0xe48b_ff59),
            block(UF2_FLAG_FAMILY_ID, 0xe48b_ff59),
        ]
        .concat();
        image[516] ^= 0xff;
        assert!(matches!(
            verify(&image, &sha(&image)),
            Err(AppError::DeviceUpdateRejected(_))
        ));
    }

    #[test]
    fn parses_release_tags() {
        assert_eq!(release_version("v1.2.3").as_deref(), Some("1.2.3"));
        assert_eq!(release_version("1.2.3").as_deref(), Some("1.2.3"));
        assert_eq!(release_version("v1.2.3-beta"), None);
        assert_eq!(release_version("v1.2"), None);
    }
}

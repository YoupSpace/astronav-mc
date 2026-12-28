//! Future extension contract for MK1 telemetry. No serial transport is implemented.
#![allow(dead_code)]
use crate::{domain::TelemetrySample, error::Result};
pub trait SerialTelemetrySource: Send + Sync {
    fn connect(&mut self) -> Result<()>;
    fn disconnect(&mut self) -> Result<()>;
    fn next_sample(&mut self) -> Result<Option<TelemetrySample>>;
}

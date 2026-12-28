use crate::error::{AppError, Result};
use std::{
    sync::{Arc, Condvar, Mutex},
    time::Duration,
};

/// How long an eject waits for running device reads to finish.
const EJECT_READ_WAIT: Duration = Duration::from_secs(5);

/// Makes an update install mutually exclusive with device writes and video exports,
/// and a device firmware flash or eject exclusive with all of them.
#[derive(Default)]
pub struct BusyTracker {
    inner: Mutex<BusyState>,
    reads_done: Condvar,
}

#[derive(Default)]
struct BusyState {
    operations: usize,
    /// Device reads (listing or opening logs, reading settings) that an eject waits for.
    reads: usize,
    installing: bool,
    flashing: bool,
    ejecting: bool,
}

impl BusyTracker {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    fn state(&self) -> std::sync::MutexGuard<'_, BusyState> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn begin_operation(self: &Arc<Self>) -> Result<OperationGuard> {
        let mut state = self.state();
        if state.installing {
            return Err(AppError::UpdateInProgress);
        }
        if state.flashing {
            return Err(AppError::FirmwareUpdateInProgress);
        }
        if state.ejecting {
            return Err(AppError::EjectInProgress);
        }
        state.operations += 1;
        Ok(OperationGuard {
            tracker: Arc::clone(self),
        })
    }

    pub fn begin_install(self: &Arc<Self>) -> Result<InstallGuard> {
        let mut state = self.state();
        if state.installing {
            return Err(AppError::UpdateInProgress);
        }
        if state.operations > 0 || state.flashing || state.ejecting {
            return Err(AppError::UpdateBlocked);
        }
        state.installing = true;
        Ok(InstallGuard {
            tracker: Arc::clone(self),
        })
    }

    pub fn begin_flash(self: &Arc<Self>) -> Result<FlashGuard> {
        let mut state = self.state();
        if state.installing {
            return Err(AppError::UpdateInProgress);
        }
        if state.flashing {
            return Err(AppError::FirmwareUpdateInProgress);
        }
        if state.operations > 0 {
            return Err(AppError::FirmwareUpdateBlocked);
        }
        if state.ejecting {
            return Err(AppError::EjectInProgress);
        }
        state.flashing = true;
        Ok(FlashGuard {
            tracker: Arc::clone(self),
        })
    }

    /// A read of device files. Reads run alongside each other and alongside
    /// operations; only an eject in progress refuses them.
    pub fn begin_read(self: &Arc<Self>) -> Result<ReadGuard> {
        let mut state = self.state();
        if state.ejecting {
            return Err(AppError::EjectInProgress);
        }
        state.reads += 1;
        Ok(ReadGuard {
            tracker: Arc::clone(self),
        })
    }

    /// Refuses while a write runs; stops new reads and waits for running ones to finish.
    /// Blocks for up to `EJECT_READ_WAIT`, so call it off the async runtime.
    pub fn begin_eject(self: &Arc<Self>) -> Result<EjectGuard> {
        let mut state = self.state();
        if state.ejecting {
            return Err(AppError::EjectInProgress);
        }
        if state.operations > 0 || state.flashing || state.installing {
            return Err(AppError::EjectBlocked);
        }
        state.ejecting = true;
        let (mut state, wait) = self
            .reads_done
            .wait_timeout_while(state, EJECT_READ_WAIT, |state| state.reads > 0)
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if wait.timed_out() {
            state.ejecting = false;
            return Err(AppError::EjectBlocked);
        }
        Ok(EjectGuard {
            tracker: Arc::clone(self),
        })
    }
}

pub struct OperationGuard {
    tracker: Arc<BusyTracker>,
}

impl Drop for OperationGuard {
    fn drop(&mut self) {
        let mut state = self.tracker.state();
        state.operations = state.operations.saturating_sub(1);
    }
}

pub struct ReadGuard {
    tracker: Arc<BusyTracker>,
}

impl Drop for ReadGuard {
    fn drop(&mut self) {
        let mut state = self.tracker.state();
        state.reads = state.reads.saturating_sub(1);
        if state.reads == 0 {
            self.tracker.reads_done.notify_all();
        }
    }
}

pub struct InstallGuard {
    tracker: Arc<BusyTracker>,
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        self.tracker.state().installing = false;
    }
}

pub struct FlashGuard {
    tracker: Arc<BusyTracker>,
}

impl Drop for FlashGuard {
    fn drop(&mut self) {
        self.tracker.state().flashing = false;
    }
}

pub struct EjectGuard {
    tracker: Arc<BusyTracker>,
}

impl Drop for EjectGuard {
    fn drop(&mut self) {
        self.tracker.state().ejecting = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::AppError;

    #[test]
    fn install_allowed_when_idle() {
        let busy = BusyTracker::new();
        assert!(busy.begin_install().is_ok());
    }

    #[test]
    fn install_blocked_while_operation_runs() {
        let busy = BusyTracker::new();
        let _op = busy.begin_operation().unwrap();
        assert!(matches!(busy.begin_install(), Err(AppError::UpdateBlocked)));
    }

    #[test]
    fn operation_guard_released_on_drop() {
        let busy = BusyTracker::new();
        drop(busy.begin_operation().unwrap());
        assert!(busy.begin_install().is_ok());
    }

    #[test]
    fn concurrent_operations_all_must_finish() {
        let busy = BusyTracker::new();
        let a = busy.begin_operation().unwrap();
        let b = busy.begin_operation().unwrap();
        drop(a);
        assert!(matches!(busy.begin_install(), Err(AppError::UpdateBlocked)));
        drop(b);
        assert!(busy.begin_install().is_ok());
    }

    #[test]
    fn operation_refused_while_installing() {
        let busy = BusyTracker::new();
        let _install = busy.begin_install().unwrap();
        assert!(matches!(
            busy.begin_operation(),
            Err(AppError::UpdateInProgress)
        ));
    }

    #[test]
    fn second_install_refused_while_installing() {
        let busy = BusyTracker::new();
        let _install = busy.begin_install().unwrap();
        assert!(matches!(
            busy.begin_install(),
            Err(AppError::UpdateInProgress)
        ));
    }

    #[test]
    fn install_guard_released_on_drop() {
        let busy = BusyTracker::new();
        drop(busy.begin_install().unwrap());
        assert!(busy.begin_operation().is_ok());
    }

    #[test]
    fn flash_blocked_while_operation_runs() {
        let busy = BusyTracker::new();
        let _op = busy.begin_operation().unwrap();
        assert!(matches!(
            busy.begin_flash(),
            Err(AppError::FirmwareUpdateBlocked)
        ));
    }

    #[test]
    fn flash_refused_while_installing() {
        let busy = BusyTracker::new();
        let _install = busy.begin_install().unwrap();
        assert!(matches!(
            busy.begin_flash(),
            Err(AppError::UpdateInProgress)
        ));
    }

    #[test]
    fn operations_and_install_refused_while_flashing() {
        let busy = BusyTracker::new();
        let flash = busy.begin_flash().unwrap();
        assert!(matches!(
            busy.begin_operation(),
            Err(AppError::FirmwareUpdateInProgress)
        ));
        assert!(matches!(busy.begin_install(), Err(AppError::UpdateBlocked)));
        assert!(matches!(
            busy.begin_flash(),
            Err(AppError::FirmwareUpdateInProgress)
        ));
        drop(flash);
        assert!(busy.begin_operation().is_ok());
    }

    #[test]
    fn guards_are_send() {
        fn assert_send<T: Send>() {}
        assert_send::<OperationGuard>();
        assert_send::<InstallGuard>();
        assert_send::<FlashGuard>();
    }

    #[test]
    fn eject_waits_for_running_work_and_blocks_new_work() {
        let busy = BusyTracker::new();
        let op = busy.begin_operation().unwrap();
        assert!(matches!(busy.begin_eject(), Err(AppError::EjectBlocked)));
        drop(op);
        let eject = busy.begin_eject().unwrap();
        assert!(matches!(
            busy.begin_operation(),
            Err(AppError::EjectInProgress)
        ));
        assert!(matches!(busy.begin_flash(), Err(AppError::EjectInProgress)));
        assert!(matches!(busy.begin_install(), Err(AppError::UpdateBlocked)));
        assert!(matches!(busy.begin_eject(), Err(AppError::EjectInProgress)));
        drop(eject);
        assert!(busy.begin_operation().is_ok());
    }

    #[test]
    fn eject_waits_for_running_reads_and_refuses_new_ones() {
        let busy = BusyTracker::new();
        let read = busy.begin_read().unwrap();
        let finisher = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            drop(read);
        });
        let eject = busy.begin_eject().unwrap();
        finisher.join().unwrap();
        assert!(matches!(busy.begin_read(), Err(AppError::EjectInProgress)));
        drop(eject);
        assert!(busy.begin_read().is_ok());
    }
}

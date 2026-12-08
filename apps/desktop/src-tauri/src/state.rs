use crate::models::{DueStatusSnapshot, OfflinePayload, PendingPkceOAuth};
use std::collections::HashSet;
use std::sync::Mutex;

pub struct AppRuntimeState {
    pub http: reqwest::Client,
    pub due_summary: Mutex<DueStatusSnapshot>,
    pub last_notified_due_count: Mutex<usize>,
    pub last_notified_at: Mutex<Option<std::time::Instant>>,
    pub offline_payload: Mutex<Option<OfflinePayload>>,
    pub pending_oauth: Mutex<Option<PendingPkceOAuth>>,
    pub hydrated_tokens: Mutex<HashSet<String>>,
    pub registered_shortcut: Mutex<Option<String>>,
    pub active_workspace_instance: Mutex<Option<String>>,
}

impl AppRuntimeState {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(format!("evalia-desktop/{}", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            http,
            due_summary: Mutex::new(DueStatusSnapshot::default()),
            last_notified_due_count: Mutex::new(0),
            last_notified_at: Mutex::new(None),
            offline_payload: Mutex::new(None),
            pending_oauth: Mutex::new(None),
            hydrated_tokens: Mutex::new(HashSet::new()),
            registered_shortcut: Mutex::new(None),
            active_workspace_instance: Mutex::new(None),
        }
    }

    pub fn due_snapshot(&self) -> DueStatusSnapshot {
        self.due_summary
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }
}

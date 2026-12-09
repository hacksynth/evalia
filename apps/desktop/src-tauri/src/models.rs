use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopInstanceRecord {
    pub id: String,
    pub name: String,
    pub server_url: String,
    pub insecure_lan: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_connected_at: Option<String>,
    #[serde(default = "now_iso")]
    pub created_at: String,
    #[serde(default)]
    pub has_token: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPreferences {
    #[serde(default = "default_locale")]
    pub locale: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default = "default_shortcut")]
    pub quick_capture_shortcut: String,
    #[serde(default = "default_true")]
    pub notifications_enabled: bool,
    #[serde(default = "default_interval_minutes")]
    pub reminder_interval_minutes: u64,
}

impl Default for DesktopPreferences {
    fn default() -> Self {
        Self {
            locale: default_locale(),
            theme: default_theme(),
            close_to_tray: true,
            quick_capture_shortcut: default_shortcut(),
            notifications_enabled: true,
            reminder_interval_minutes: default_interval_minutes(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DueStatusSnapshot {
    pub due_count: usize,
    pub next_due_at: Option<String>,
    pub last_checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStateSnapshot {
    pub instances: Vec<DesktopInstanceRecord>,
    pub active_instance_id: Option<String>,
    pub preferences: DesktopPreferences,
    pub due_summary: DueStatusSnapshot,
    pub updater_configured: bool,
    pub app_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflinePayload {
    pub instance_id: String,
    pub instance_name: String,
    pub server_url: String,
    pub reason: String,
    pub occurred_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub configured: bool,
    pub available: bool,
    pub current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyHttpRequest {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub body_text: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyHttpResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: HashMap<String, String>,
    pub body_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeUploadFileInput {
    pub instance_id: String,
    pub subject_id: String,
    pub file_path: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub parser_mode: Option<String>,
    /// Sends `Prefer: respond-async` so servers with a background worker answer 202 + job.
    #[serde(default)]
    pub prefer_async: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAuthCompletedEvent {
    pub instance_id: String,
    pub user: serde_json::Value,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopDeepLinkNotice {
    pub kind: String,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct PendingPkceOAuth {
    pub instance_id: String,
    pub server_url: String,
    pub state: String,
    pub code_verifier: String,
    pub created_at: std::time::Instant,
}

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn default_locale() -> String {
    "zh-CN".to_string()
}

fn default_theme() -> String {
    "system".to_string()
}

fn default_true() -> bool {
    true
}

fn default_shortcut() -> String {
    "CommandOrControl+Shift+E".to_string()
}

fn default_interval_minutes() -> u64 {
    15
}

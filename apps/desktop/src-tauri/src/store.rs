use crate::models::{
    DesktopInstanceRecord, DesktopPreferences, DesktopStateSnapshot, DueStatusSnapshot,
};
use crate::secrets;
use serde_json::json;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = "evalia-desktop.json";
const KEY_INSTANCES: &str = "instances";
const KEY_ACTIVE_INSTANCE_ID: &str = "activeInstanceId";
const KEY_PREFERENCES: &str = "preferences";

pub fn load_instances(app: &AppHandle) -> Vec<DesktopInstanceRecord> {
    let Ok(store) = app.store(STORE_FILE) else {
        return Vec::new();
    };
    let mut list: Vec<DesktopInstanceRecord> = store
        .get(KEY_INSTANCES)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();

    for item in &mut list {
        item.has_token = secrets::has_token(app, &item.id);
    }
    list
}

pub fn save_instances(app: &AppHandle, instances: &[DesktopInstanceRecord]) -> Result<(), String> {
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("Failed to open desktop store: {e}"))?;
    // Strip transient has_token flag before persisting
    let sanitized: Vec<DesktopInstanceRecord> = instances
        .iter()
        .cloned()
        .map(|mut item| {
            item.has_token = false;
            item
        })
        .collect();
    store.set(KEY_INSTANCES, json!(sanitized));
    store
        .save()
        .map_err(|e| format!("Failed to save instances: {e}"))?;
    Ok(())
}

pub fn load_active_instance_id(app: &AppHandle) -> Option<String> {
    let store = app.store(STORE_FILE).ok()?;
    store
        .get(KEY_ACTIVE_INSTANCE_ID)
        .and_then(|v| v.as_str().map(|s| s.to_string()))
}

pub fn save_active_instance_id(app: &AppHandle, id: Option<&str>) -> Result<(), String> {
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("Failed to open desktop store: {e}"))?;
    match id {
        Some(value) => store.set(KEY_ACTIVE_INSTANCE_ID, json!(value)),
        None => {
            store.delete(KEY_ACTIVE_INSTANCE_ID);
        }
    }
    store
        .save()
        .map_err(|e| format!("Failed to save active instance id: {e}"))?;
    Ok(())
}

pub fn load_preferences(app: &AppHandle) -> DesktopPreferences {
    let Ok(store) = app.store(STORE_FILE) else {
        return DesktopPreferences::default();
    };
    store
        .get(KEY_PREFERENCES)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

pub fn save_preferences(app: &AppHandle, prefs: &DesktopPreferences) -> Result<(), String> {
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("Failed to open desktop store: {e}"))?;
    store.set(KEY_PREFERENCES, json!(prefs));
    store
        .save()
        .map_err(|e| format!("Failed to save preferences: {e}"))?;
    Ok(())
}

pub fn is_updater_configured(app: &AppHandle) -> bool {
    let Some(updater_cfg) = app.config().plugins.0.get("updater") else {
        return false;
    };
    let pubkey_ok = updater_cfg
        .get("pubkey")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let endpoints_ok = updater_cfg
        .get("endpoints")
        .and_then(|v| v.as_array())
        .map(|arr| !arr.is_empty())
        .unwrap_or(false);
    pubkey_ok && endpoints_ok
}

pub fn build_state_snapshot(
    app: &AppHandle,
    due_summary: DueStatusSnapshot,
) -> DesktopStateSnapshot {
    let instances = load_instances(app);
    let active_instance_id = load_active_instance_id(app).filter(|active_id| {
        instances.iter().any(|i| &i.id == active_id)
    });
    DesktopStateSnapshot {
        instances,
        active_instance_id,
        preferences: load_preferences(app),
        due_summary,
        updater_configured: is_updater_configured(app),
        app_version: app.package_info().version.to_string(),
    }
}

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const KEYRING_SERVICE: &str = "dev.evalia.desktop";
const FALLBACK_FILENAME: &str = "tokens.isolated.json";

fn account_key(instance_id: &str) -> String {
    format!("instance:{instance_id}")
}

fn fallback_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve app config dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create config dir: {e}"))?;
    Ok(dir.join(FALLBACK_FILENAME))
}

fn read_fallback_map(app: &AppHandle) -> HashMap<String, String> {
    let Ok(path) = fallback_path(app) else {
        return HashMap::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return HashMap::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn write_fallback_map(app: &AppHandle, map: &HashMap<String, String>) -> Result<(), String> {
    let path = fallback_path(app)?;
    let serialized = serde_json::to_string_pretty(map)
        .map_err(|e| format!("Failed to serialize fallback tokens: {e}"))?;
    fs::write(&path, serialized)
        .map_err(|e| format!("Failed to write fallback token file: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    Ok(())
}

/// Persists a bearer session token in the OS keyring (macOS Keychain / Windows Credential Manager /
/// Linux Secret Service), gracefully falling back to a 0600-permissioned isolated file when no
/// OS secret service daemon is available (e.g. minimal Linux WMs / headless environments).
pub fn store_token(app: &AppHandle, instance_id: &str, token: &str) -> Result<(), String> {
    let key = account_key(instance_id);
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &key) {
        if entry.set_password(token).is_ok() {
            // Remove any stale fallback copy if keyring succeeded
            let mut map = read_fallback_map(app);
            if map.remove(instance_id).is_some() {
                let _ = write_fallback_map(app, &map);
            }
            return Ok(());
        }
    }

    let mut map = read_fallback_map(app);
    map.insert(instance_id.to_string(), token.to_string());
    write_fallback_map(app, &map)
}

pub fn load_token(app: &AppHandle, instance_id: &str) -> Option<String> {
    let key = account_key(instance_id);
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &key) {
        if let Ok(secret) = entry.get_password() {
            if !secret.trim().is_empty() {
                return Some(secret);
            }
        }
    }

    let map = read_fallback_map(app);
    map.get(instance_id)
        .filter(|value| !value.trim().is_empty())
        .cloned()
}

pub fn delete_token(app: &AppHandle, instance_id: &str) {
    let key = account_key(instance_id);
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &key) {
        let _ = entry.delete_credential();
    }

    let mut map = read_fallback_map(app);
    if map.remove(instance_id).is_some() {
        let _ = write_fallback_map(app, &map);
    }
}

pub fn has_token(app: &AppHandle, instance_id: &str) -> bool {
    load_token(app, instance_id).is_some()
}

use crate::models::{
    now_iso, DesktopAuthCompletedEvent, DesktopDeepLinkNotice, DesktopInstanceRecord,
    DesktopPreferences, DesktopStateSnapshot, DueStatusSnapshot, NativeUploadFileInput,
    OfflinePayload, PendingPkceOAuth, ProxyHttpRequest, ProxyHttpResponse, UpdateCheckResult,
};
use crate::network::{build_oauth_start_url, create_pkce_pair, validate_instance_url};
use crate::secrets;
use crate::state::AppRuntimeState;
use crate::store;
use crate::tray;
use crate::workspace;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::multipart::{Form, Part};
use serde_json::json;
use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use url::Url;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_updater::UpdaterExt;

#[tauri::command]
pub fn get_desktop_state(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
) -> DesktopStateSnapshot {
    store::build_state_snapshot(&app, state.due_snapshot())
}

#[tauri::command]
pub fn upsert_instance(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    mut instance: DesktopInstanceRecord,
) -> Result<DesktopStateSnapshot, String> {
    let validated = validate_instance_url(&instance.server_url)?;
    instance.server_url = validated.normalized_url;
    instance.insecure_lan = validated.insecure_lan;
    if instance.name.trim().is_empty() {
        instance.name = validated.hostname;
    }

    let mut instances = store::load_instances(&app);
    if let Some(existing) = instances.iter_mut().find(|i| i.id == instance.id) {
        let created = existing.created_at.clone();
        *existing = instance.clone();
        existing.created_at = created;
    } else {
        if instance.created_at.trim().is_empty() {
            instance.created_at = now_iso();
        }
        instances.push(instance.clone());
    }

    store::save_instances(&app, &instances)?;
    if store::load_active_instance_id(&app).is_none() {
        store::save_active_instance_id(&app, Some(&instance.id))?;
    }

    workspace::emit_state_updated(&app);
    Ok(store::build_state_snapshot(&app, state.due_snapshot()))
}

#[tauri::command]
pub fn delete_instance(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    instance_id: String,
) -> Result<DesktopStateSnapshot, String> {
    let mut instances = store::load_instances(&app);
    instances.retain(|i| i.id != instance_id);
    store::save_instances(&app, &instances)?;
    secrets::delete_token(&app, &instance_id);

    if store::load_active_instance_id(&app).as_deref() == Some(instance_id.as_str()) {
        let next_active = instances.first().map(|i| i.id.as_str());
        store::save_active_instance_id(&app, next_active)?;
    }

    workspace::emit_state_updated(&app);
    Ok(store::build_state_snapshot(&app, state.due_snapshot()))
}

#[tauri::command]
pub fn set_active_instance(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    instance_id: String,
) -> Result<DesktopStateSnapshot, String> {
    let instances = store::load_instances(&app);
    if !instances.iter().any(|i| i.id == instance_id) {
        return Err("Instance not found.".to_string());
    }
    store::save_active_instance_id(&app, Some(&instance_id))?;
    workspace::emit_state_updated(&app);
    Ok(store::build_state_snapshot(&app, state.due_snapshot()))
}

#[tauri::command]
pub fn save_instance_token(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    instance_id: String,
    token: String,
    user_email: Option<String>,
    user_name: Option<String>,
) -> Result<DesktopStateSnapshot, String> {
    secrets::store_token(&app, &instance_id, token.trim())?;
    if let Ok(mut hydrated) = state.hydrated_tokens.lock() {
        hydrated.retain(|k| !k.starts_with(&format!("{instance_id}:")));
    }

    let mut instances = store::load_instances(&app);
    for item in &mut instances {
        if item.id == instance_id {
            if user_email.is_some() {
                item.user_email = user_email.clone();
            }
            if user_name.is_some() {
                item.user_name = user_name.clone();
            }
        }
    }
    store::save_instances(&app, &instances)?;
    workspace::emit_state_updated(&app);
    Ok(store::build_state_snapshot(&app, state.due_snapshot()))
}

#[tauri::command]
pub fn clear_instance_token(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    instance_id: String,
) -> Result<DesktopStateSnapshot, String> {
    secrets::delete_token(&app, &instance_id);
    if let Ok(mut hydrated) = state.hydrated_tokens.lock() {
        hydrated.retain(|k| !k.starts_with(&format!("{instance_id}:")));
    }
    let mut instances = store::load_instances(&app);
    for item in &mut instances {
        if item.id == instance_id {
            item.user_email = None;
            item.user_name = None;
        }
    }
    store::save_instances(&app, &instances)?;
    workspace::emit_state_updated(&app);
    Ok(store::build_state_snapshot(&app, state.due_snapshot()))
}

#[tauri::command]
pub fn get_instance_token(app: AppHandle, instance_id: String) -> Option<String> {
    secrets::load_token(&app, &instance_id)
}

#[tauri::command]
pub fn update_preferences(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    mut preferences: DesktopPreferences,
) -> Result<DesktopStateSnapshot, String> {
    preferences.reminder_interval_minutes = preferences.reminder_interval_minutes.clamp(5, 240);
    if preferences.quick_capture_shortcut.trim().is_empty() {
        preferences.quick_capture_shortcut = "CommandOrControl+Shift+E".to_string();
    }

    store::save_preferences(&app, &preferences)?;
    let _ = register_quick_capture_shortcut(&app, &preferences.quick_capture_shortcut);
    tray::update_tray_due_status(&app);
    workspace::emit_state_updated(&app);
    Ok(store::build_state_snapshot(&app, state.due_snapshot()))
}

#[tauri::command]
pub async fn open_workspace(
    app: AppHandle,
    instance_id: String,
    relative_path: Option<String>,
) -> Result<(), String> {
    workspace::open_workspace_window(&app, &instance_id, relative_path.as_deref().unwrap_or("/"))
        .await
}

#[tauri::command]
pub async fn start_browser_oauth(
    app: AppHandle,
    instance_id: String,
    provider: String,
) -> Result<(), String> {
    launch_browser_oauth_flow(&app, &instance_id, &provider).await
}

#[tauri::command]
pub fn open_quick_capture(app: AppHandle) -> Result<(), String> {
    workspace::toggle_quick_capture_window(&app, true)
}

#[tauri::command]
pub fn hide_quick_capture(app: AppHandle) {
    workspace::hide_quick_capture_window(&app);
}

#[tauri::command]
pub fn show_instance_manager(app: AppHandle) {
    workspace::show_main_shell(&app, "instances");
}

#[tauri::command]
pub fn get_offline_payload(state: State<'_, AppRuntimeState>) -> Option<OfflinePayload> {
    state.offline_payload.lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
pub async fn refresh_due_status(app: AppHandle) -> Result<DueStatusSnapshot, String> {
    poll_due_status_and_notify(&app, false).await
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle) -> Result<UpdateCheckResult, String> {
    run_update_check(&app).await
}

#[tauri::command]
pub async fn install_available_update(app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if !store::is_updater_configured(&app) {
            return Err("Auto-updater signing key is not configured for this build.".to_string());
        }
        let updater = app
            .updater()
            .map_err(|e| format!("Updater unavailable: {e}"))?;
        if let Some(update) = updater
            .check()
            .await
            .map_err(|e| format!("Failed to check updates: {e}"))?
        {
            update
                .download_and_install(|_, _| {}, || {})
                .await
                .map_err(|e| format!("Failed to install update: {e}"))?;
            app.restart();
        }
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Err("Updater is only supported on desktop platforms.".to_string())
    }
}

/// Native HTTP proxy for the local desktop shell so Quick Capture and multi-instance probing
/// never need wildcard CORS on the self-hosted Evalia server.
#[tauri::command]
pub async fn proxy_http_request(
    state: State<'_, AppRuntimeState>,
    request: ProxyHttpRequest,
) -> Result<ProxyHttpResponse, String> {
    // Enforce the same HTTPS / LAN HTTP transport security policy in Rust
    validate_instance_url(&request.url)?;

    let method = reqwest::Method::from_str(&request.method.to_uppercase())
        .map_err(|_| format!("Unsupported HTTP method: {}", request.method))?;

    let mut header_map = HeaderMap::new();
    for (k, v) in &request.headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            header_map.insert(name, val);
        }
    }

    let timeout = Duration::from_millis(request.timeout_ms.unwrap_or(30_000).clamp(1_000, 180_000));
    let mut builder = state
        .http
        .request(method, &request.url)
        .headers(header_map)
        .timeout(timeout);

    if let Some(body) = request.body_text {
        builder = builder.body(body);
    }

    let response = builder
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    let status = response.status().as_u16();
    let status_text = response
        .status()
        .canonical_reason()
        .unwrap_or("")
        .to_string();

    let mut headers = HashMap::new();
    for (name, value) in response.headers() {
        if let Ok(val_str) = value.to_str() {
            headers.insert(name.as_str().to_string(), val_str.to_string());
        }
    }

    let body_text = response
        .text()
        .await
        .map_err(|e| format!("Failed to read HTTP response body: {e}"))?;

    Ok(ProxyHttpResponse {
        status,
        status_text,
        headers,
        body_text,
    })
}

/// Streams a local file from disk directly into `POST /api/subjects/:id/sources` via multipart/form-data.
#[tauri::command]
pub async fn upload_native_source_file(
    app: AppHandle,
    state: State<'_, AppRuntimeState>,
    input: NativeUploadFileInput,
) -> Result<serde_json::Value, String> {
    let instances = store::load_instances(&app);
    let instance = instances
        .iter()
        .find(|i| i.id == input.instance_id)
        .ok_or_else(|| "Active instance not found.".to_string())?;

    let validated = validate_instance_url(&instance.server_url)?;
    let path = Path::new(&input.file_path);
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("upload")
        .to_string();

    let bytes = tokio::fs::read(path)
        .await
        .map_err(|e| format!("Failed to read file {file_name}: {e}"))?;

    let mime = guess_mime_type(&file_name);
    let file_part = Part::bytes(bytes)
        .file_name(file_name)
        .mime_str(mime)
        .map_err(|e| format!("Invalid MIME type: {e}"))?;

    let mut form = Form::new().part("file", file_part);
    if let Some(title) = input.title.filter(|t| !t.trim().is_empty()) {
        form = form.text("title", title.trim().to_string());
    }
    if let Some(parser_mode) = input.parser_mode.filter(|m| !m.trim().is_empty()) {
        form = form.text("parserMode", parser_mode);
    }

    let url = format!(
        "{}/api/subjects/{}/sources",
        validated.normalized_url,
        urlencoding_segment(&input.subject_id)
    );

    let mut req = state
        .http
        .post(&url)
        .header(
            "X-Evalia-Client",
            format!("evalia-desktop/{}", app.package_info().version),
        )
        .timeout(Duration::from_secs(180))
        .multipart(form);

    if input.prefer_async {
        req = req.header("Prefer", "respond-async");
    }

    if let Some(token) = secrets::load_token(&app, &instance.id) {
        req = req.bearer_auth(token);
    }

    let response = req
        .send()
        .await
        .map_err(|e| format!("File upload failed: {e}"))?;

    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| format!("Failed to read upload response: {e}"))?;

    if !status.is_success() {
        if let Ok(json_err) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(msg) = json_err.get("error").and_then(|v| v.as_str()) {
                return Err(msg.to_string());
            }
        }
        return Err(format!("Upload failed (HTTP {}): {text}", status.as_u16()));
    }

    serde_json::from_str(&text).map_err(|e| format!("Invalid upload response JSON: {e}"))
}

pub async fn launch_browser_oauth_flow(
    app: &AppHandle,
    instance_id: &str,
    provider: &str,
) -> Result<(), String> {
    let instances = store::load_instances(app);
    let instance = instances
        .iter()
        .find(|i| i.id == instance_id)
        .ok_or_else(|| "Instance not found for OAuth sign-in.".to_string())?;

    let validated = validate_instance_url(&instance.server_url)?;
    let pkce = create_pkce_pair();
    let start_url = build_oauth_start_url(
        &validated.normalized_url,
        provider.trim(),
        &pkce.state,
        &pkce.code_challenge,
    )?;

    let state = app.state::<AppRuntimeState>();
    if let Ok(mut guard) = state.pending_oauth.lock() {
        *guard = Some(PendingPkceOAuth {
            instance_id: instance.id.clone(),
            server_url: validated.normalized_url,
            state: pkce.state,
            code_verifier: pkce.code_verifier,
            created_at: Instant::now(),
        });
    }

    app.opener()
        .open_url(&start_url, None::<&str>)
        .map_err(|e| format!("Failed to open system browser: {e}"))?;

    Ok(())
}

pub async fn handle_incoming_deep_link(app: &AppHandle, raw_uri: &str) {
    let Ok(parsed) = Url::parse(raw_uri.trim()) else {
        return;
    };
    if parsed.scheme() != "evalia" {
        return;
    }

    let host = parsed.host_str().unwrap_or_default();
    let params: HashMap<String, String> = parsed
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    match (host, parsed.path()) {
        ("auth", "/callback") => {
            handle_oauth_callback_deep_link(app, &params).await;
        }
        ("pair", _) => {
            handle_pairing_deep_link(app, &params).await;
        }
        ("open", _) => {
            let relative_path =
                if let Some(subject_id) = params.get("subject").filter(|s| !s.is_empty()) {
                    let base = format!("/subjects/{}", urlencoding_segment(subject_id));
                    if let Some(node_id) = params.get("node").filter(|n| !n.is_empty()) {
                        format!("{base}?node={}", urlencoding_segment(node_id))
                    } else {
                        base
                    }
                } else if let Some(path) = params
                    .get("path")
                    .filter(|p| p.starts_with('/') && !p.starts_with("//"))
                {
                    path.clone()
                } else {
                    "/".to_string()
                };

            if let Some(active_id) = store::load_active_instance_id(app) {
                let _ = workspace::open_workspace_window(app, &active_id, &relative_path).await;
            } else {
                workspace::show_main_shell(app, "instances");
            }
        }
        _ => {}
    }
}

async fn handle_oauth_callback_deep_link(app: &AppHandle, params: &HashMap<String, String>) {
    if let Some(err) = params.get("error").filter(|s| !s.is_empty()) {
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "oauth_error".to_string(),
                message: format!("Browser sign-in returned an error: {err}"),
            },
        );
        return;
    }

    let Some(code) = params.get("code").filter(|s| !s.is_empty()) else {
        return;
    };
    let Some(returned_state) = params.get("state").filter(|s| !s.is_empty()) else {
        return;
    };

    let runtime = app.state::<AppRuntimeState>();
    let pending = runtime
        .pending_oauth
        .lock()
        .ok()
        .and_then(|mut guard| guard.take());

    let Some(pending) = pending else {
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "oauth_error".to_string(),
                message: "No pending desktop OAuth session found. Please retry sign-in."
                    .to_string(),
            },
        );
        return;
    };

    if pending.state != *returned_state || pending.created_at.elapsed() > Duration::from_secs(600) {
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "oauth_error".to_string(),
                message: "OAuth state mismatch or session expired. Please try signing in again."
                    .to_string(),
            },
        );
        return;
    }

    let exchange_url = format!("{}/api/client/auth/exchange", pending.server_url);
    let response = runtime
        .http
        .post(&exchange_url)
        .header(
            "X-Evalia-Client",
            format!("evalia-desktop/{}", app.package_info().version),
        )
        .json(&json!({
            "code": code,
            "codeVerifier": pending.code_verifier,
            "deviceName": "Evalia Desktop"
        }))
        .send()
        .await;

    let Ok(res) = response else {
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "oauth_error".to_string(),
                message: "Failed to exchange OAuth code with Evalia server.".to_string(),
            },
        );
        return;
    };

    if !res.status().is_success() {
        let err_text = res.text().await.unwrap_or_default();
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "oauth_error".to_string(),
                message: format!("OAuth code exchange failed: {err_text}"),
            },
        );
        return;
    }

    let Ok(session) = res.json::<serde_json::Value>().await else {
        return;
    };
    let Some(token) = session.get("token").and_then(|v| v.as_str()) else {
        return;
    };
    let user = session.get("user").cloned().unwrap_or_else(|| json!({}));
    let user_email = user
        .get("email")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let user_name = user
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let _ = secrets::store_token(app, &pending.instance_id, token);
    if let Ok(mut hydrated) = runtime.hydrated_tokens.lock() {
        hydrated.retain(|k| !k.starts_with(&format!("{}:", pending.instance_id)));
    }

    let mut instances = store::load_instances(app);
    for item in &mut instances {
        if item.id == pending.instance_id {
            item.user_email = user_email.clone();
            item.user_name = user_name.clone();
        }
    }
    let _ = store::save_instances(app, &instances);
    let _ = store::save_active_instance_id(app, Some(&pending.instance_id));

    let _ = app.emit(
        "evalia://auth-completed",
        DesktopAuthCompletedEvent {
            instance_id: pending.instance_id.clone(),
            user,
            source: "oauth".to_string(),
        },
    );
    workspace::emit_state_updated(app);

    let _ = workspace::open_workspace_window(app, &pending.instance_id, "/").await;
}

async fn handle_pairing_deep_link(app: &AppHandle, params: &HashMap<String, String>) {
    let Some(raw_server) = params.get("server").filter(|s| !s.is_empty()) else {
        return;
    };
    let Some(raw_code) = params.get("code").filter(|s| !s.is_empty()) else {
        return;
    };

    let validated = match validate_instance_url(raw_server) {
        Ok(v) => v,
        Err(err) => {
            workspace::show_main_shell(app, "instances");
            let _ = app.emit(
                "evalia://notice",
                DesktopDeepLinkNotice {
                    kind: "pairing_error".to_string(),
                    message: err,
                },
            );
            return;
        }
    };

    let runtime = app.state::<AppRuntimeState>();
    let bootstrap_url = format!("{}/api/client/bootstrap", validated.normalized_url);
    let redeem_url = format!("{}/api/client/pairing/redeem", validated.normalized_url);
    let client_header = format!("evalia-desktop/{}", app.package_info().version);

    let redeem_res = runtime
        .http
        .post(&redeem_url)
        .header("X-Evalia-Client", &client_header)
        .json(&json!({
            "code": raw_code,
            "deviceName": "Evalia Desktop"
        }))
        .send()
        .await;

    let Ok(res) = redeem_res else {
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "pairing_error".to_string(),
                message: "Unable to reach Evalia server for pairing.".to_string(),
            },
        );
        return;
    };

    if !res.status().is_success() {
        let err_text = res.text().await.unwrap_or_default();
        workspace::show_main_shell(app, "instances");
        let _ = app.emit(
            "evalia://notice",
            DesktopDeepLinkNotice {
                kind: "pairing_error".to_string(),
                message: format!("Pairing code invalid or expired: {err_text}"),
            },
        );
        return;
    }

    let Ok(session) = res.json::<serde_json::Value>().await else {
        return;
    };
    let Some(token) = session.get("token").and_then(|v| v.as_str()) else {
        return;
    };
    let user = session.get("user").cloned().unwrap_or_else(|| json!({}));
    let user_email = user
        .get("email")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let user_name = user
        .get("name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let bootstrap_json = runtime
        .http
        .get(&bootstrap_url)
        .header("X-Evalia-Client", &client_header)
        .send()
        .await
        .ok()
        .filter(|r| r.status().is_success());
    let bootstrap = match bootstrap_json {
        Some(r) => r.json::<serde_json::Value>().await.ok(),
        None => None,
    };
    let version = bootstrap
        .as_ref()
        .and_then(|b| b.get("version"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let auth_mode = bootstrap
        .as_ref()
        .and_then(|b| b.get("authMode"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut instances = store::load_instances(app);
    let instance_id = if let Some(existing) = instances
        .iter_mut()
        .find(|i| i.server_url == validated.normalized_url)
    {
        existing.version = version.or(existing.version.clone());
        existing.auth_mode = auth_mode.or(existing.auth_mode.clone());
        existing.user_email = user_email.clone();
        existing.user_name = user_name.clone();
        existing.id.clone()
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        instances.push(DesktopInstanceRecord {
            id: id.clone(),
            name: validated.hostname.clone(),
            server_url: validated.normalized_url.clone(),
            insecure_lan: validated.insecure_lan,
            version,
            auth_mode,
            user_email: user_email.clone(),
            user_name: user_name.clone(),
            last_connected_at: Some(now_iso()),
            created_at: now_iso(),
            has_token: true,
        });
        id
    };

    let _ = store::save_instances(app, &instances);
    let _ = store::save_active_instance_id(app, Some(&instance_id));
    let _ = secrets::store_token(app, &instance_id, token);

    let _ = app.emit(
        "evalia://auth-completed",
        DesktopAuthCompletedEvent {
            instance_id: instance_id.clone(),
            user,
            source: "pairing".to_string(),
        },
    );
    workspace::emit_state_updated(app);

    let _ = workspace::open_workspace_window(app, &instance_id, "/").await;
}

pub async fn poll_due_status_and_notify(
    app: &AppHandle,
    allow_notify: bool,
) -> Result<DueStatusSnapshot, String> {
    let instances = store::load_instances(app);
    let active_id = store::load_active_instance_id(app);
    let Some(instance) = active_id
        .as_deref()
        .and_then(|id| instances.iter().find(|i| i.id == id))
    else {
        return Ok(DueStatusSnapshot::default());
    };

    let token = secrets::load_token(app, &instance.id);
    if token.is_none() && instance.auth_mode.as_deref() != Some("local_single_user") {
        return Ok(DueStatusSnapshot::default());
    }

    let validated = validate_instance_url(&instance.server_url)?;
    let url = format!("{}/api/practice/queue?limit=20", validated.normalized_url);
    let runtime = app.state::<AppRuntimeState>();
    let mut req = runtime
        .http
        .get(&url)
        .header(
            "X-Evalia-Client",
            format!("evalia-desktop/{}", app.package_info().version),
        )
        .timeout(Duration::from_secs(10));

    if let Some(tok) = token {
        req = req.bearer_auth(tok);
    }

    let res = req
        .send()
        .await
        .map_err(|e| format!("Failed to poll due queue: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("Due queue returned HTTP {}", res.status().as_u16()));
    }

    let body = res
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid practice queue JSON: {e}"))?;

    let due_count = body.get("totalDue").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let next_due_at = body
        .get("queue")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|item| item.get("dueAt"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let snapshot = DueStatusSnapshot {
        due_count,
        next_due_at,
        last_checked_at: Some(now_iso()),
    };

    if let Ok(mut guard) = runtime.due_summary.lock() {
        *guard = snapshot.clone();
    }

    tray::update_tray_due_status(app);
    workspace::emit_state_updated(app);

    let prefs = store::load_preferences(app);
    if allow_notify && prefs.notifications_enabled && due_count > 0 {
        let should_notify = {
            let prev_count = runtime
                .last_notified_due_count
                .lock()
                .map(|g| *g)
                .unwrap_or(0);
            let cooldown_ok = runtime
                .last_notified_at
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|t| t.elapsed() >= Duration::from_secs(30 * 60))
                .unwrap_or(true);
            due_count > prev_count || cooldown_ok
        };

        if should_notify {
            let (title, body_text) = if prefs.locale == "en" {
                (
                    format!("Evalia — {due_count} cards due"),
                    format!(
                        "{} has {due_count} FSRS cards ready for spaced review.",
                        instance.name
                    ),
                )
            } else {
                (
                    format!("Evalia 复习提醒 — {due_count} 张卡片待复习"),
                    format!(
                        "实例「{}」当前有 {due_count} 张 FSRS 复习卡片已到期。",
                        instance.name
                    ),
                )
            };

            let _ = app
                .notification()
                .builder()
                .title(title)
                .body(body_text)
                .show();

            if let Ok(mut c) = runtime.last_notified_due_count.lock() {
                *c = due_count;
            }
            if let Ok(mut t) = runtime.last_notified_at.lock() {
                *t = Some(Instant::now());
            }
        }
    }

    Ok(snapshot)
}

pub async fn run_update_check(app: &AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    if !store::is_updater_configured(app) {
        return Ok(UpdateCheckResult {
            configured: false,
            available: false,
            current_version,
            latest_version: None,
            notes: None,
            message: "Auto-updater signing key is not configured for this build.".to_string(),
        });
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let updater = app
            .updater()
            .map_err(|e| format!("Failed to initialize updater: {e}"))?;
        match updater.check().await {
            Ok(Some(update)) => Ok(UpdateCheckResult {
                configured: true,
                available: true,
                current_version,
                latest_version: Some(update.version.clone()),
                notes: update.body.clone(),
                message: format!("Evalia v{} is available.", update.version),
            }),
            Ok(None) => Ok(UpdateCheckResult {
                configured: true,
                available: false,
                current_version: current_version.clone(),
                latest_version: Some(current_version),
                notes: None,
                message: "You are already running the latest version of Evalia.".to_string(),
            }),
            Err(err) => Err(format!("Failed to check for updates: {err}")),
        }
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Ok(UpdateCheckResult {
            configured: false,
            available: false,
            current_version,
            latest_version: None,
            notes: None,
            message: "Updater is only available on desktop.".to_string(),
        })
    }
}

pub fn register_quick_capture_shortcut(app: &AppHandle, shortcut_str: &str) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let shortcut = shortcut_str.trim();
        if shortcut.is_empty() {
            return Ok(());
        }

        let gs = app.global_shortcut();
        if let Some(state) = app.try_state::<AppRuntimeState>() {
            if let Ok(mut prev) = state.registered_shortcut.lock() {
                if let Some(old) = prev.take() {
                    let _ = gs.unregister(old.as_str());
                }
            }
        }

        gs.on_shortcut(shortcut, |app, _shortcut, event| {
            if matches!(event.state, ShortcutState::Pressed) {
                let _ = workspace::toggle_quick_capture_window(app, false);
            }
        })
        .map_err(|e| format!("Failed to register global shortcut '{shortcut}': {e}"))?;

        if let Some(state) = app.try_state::<AppRuntimeState>() {
            if let Ok(mut prev) = state.registered_shortcut.lock() {
                *prev = Some(shortcut.to_string());
            }
        }
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, shortcut_str);
    }

    Ok(())
}

fn guess_mime_type(file_name: &str) -> &'static str {
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".pdf") {
        "application/pdf"
    } else if lower.ends_with(".md") || lower.ends_with(".markdown") {
        "text/markdown"
    } else if lower.ends_with(".txt") {
        "text/plain"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}

fn urlencoding_segment(input: &str) -> String {
    url::form_urlencoded::byte_serialize(input.as_bytes()).collect()
}

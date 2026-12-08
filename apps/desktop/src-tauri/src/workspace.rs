use crate::commands;
use crate::models::{now_iso, OfflinePayload};
use crate::network::validate_instance_url;
use crate::secrets;
use crate::state::AppRuntimeState;
use crate::store;
use crate::tray;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_opener::OpenerExt;
use url::Url;

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const WORKSPACE_WINDOW_LABEL: &str = "workspace";
pub const QUICK_CAPTURE_WINDOW_LABEL: &str = "quick-capture";

pub fn show_main_shell(app: &AppHandle, view: &str) {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = win.emit("evalia://show-view", view);
    }
}

pub fn emit_state_updated(app: &AppHandle) {
    let due = app
        .try_state::<AppRuntimeState>()
        .map(|s| s.due_snapshot())
        .unwrap_or_default();
    let snapshot = store::build_state_snapshot(app, due);
    let _ = app.emit("evalia://state-updated", snapshot);
}

pub fn show_offline_fallback(app: &AppHandle, payload: OfflinePayload) {
    if let Some(state) = app.try_state::<AppRuntimeState>() {
        if let Ok(mut guard) = state.offline_payload.lock() {
            *guard = Some(payload.clone());
        }
    }
    if let Some(ws) = app.get_webview_window(WORKSPACE_WINDOW_LABEL) {
        let _ = ws.hide();
    }
    if let Some(main) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        let _ = main.emit("evalia://offline", payload);
    }
}

pub fn toggle_quick_capture_window(app: &AppHandle, force_show: bool) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let visible = existing.is_visible().unwrap_or(false);
        if visible && !force_show {
            let _ = existing.hide();
        } else {
            let _ = existing.show();
            let _ = existing.unminimize();
            let _ = existing.set_focus();
            emit_state_updated(app);
        }
        return Ok(());
    }

    let url = WebviewUrl::App("index.html?view=quick-capture".into());
    let win = WebviewWindowBuilder::new(app, QUICK_CAPTURE_WINDOW_LABEL, url)
        .title("Evalia Quick Capture")
        .inner_size(580.0, 520.0)
        .min_inner_size(460.0, 420.0)
        .resizable(true)
        .always_on_top(true)
        .center()
        .build()
        .map_err(|e| format!("Failed to create Quick Capture window: {e}"))?;

    let win_clone = win.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = win_clone.hide();
        }
    });

    Ok(())
}

pub fn hide_quick_capture_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(QUICK_CAPTURE_WINDOW_LABEL) {
        let _ = win.hide();
    }
}

fn build_workspace_init_script(instance_id: &str, app_version: &str, allowed_origin: &str) -> String {
    let safe_instance = serde_json::to_string(instance_id).unwrap_or_else(|_| "\"\"".to_string());
    let safe_version = serde_json::to_string(app_version).unwrap_or_else(|_| "\"0.3.0\"".to_string());
    let safe_origin = serde_json::to_string(allowed_origin).unwrap_or_else(|_| "\"\"".to_string());

    format!(
        r#"(function() {{
  if (window.__EVALIA_DESKTOP__) return;
  var INSTANCE_ID = {safe_instance};
  var APP_VERSION = {safe_version};
  var ALLOWED_ORIGIN = {safe_origin};

  function sendBridge(action, params) {{
    try {{
      var qs = new URLSearchParams(params || {{}}).toString();
      var uri = "evalia-bridge://" + action + (qs ? "?" + qs : "");
      window.location.href = uri;
    }} catch (_) {{}}
  }}

  window.__EVALIA_DESKTOP__ = Object.freeze({{
    isDesktop: true,
    version: APP_VERSION,
    instanceId: INSTANCE_ID,
    startOAuth: function(provider) {{
      if (typeof provider === "string" && provider.trim()) {{
        sendBridge("oauth-start", {{ provider: provider.trim(), instanceId: INSTANCE_ID }});
      }}
    }},
    openInstanceManager: function() {{
      sendBridge("open-manager", {{}});
    }},
    openQuickCapture: function() {{
      sendBridge("open-quick-capture", {{}});
    }},
    openExternal: function(url) {{
      if (typeof url === "string" && /^https?:\/\//i.test(url)) {{
        sendBridge("open-external", {{ url: url }});
      }}
    }},
    reportDueStatus: function(payload) {{
      if (!payload) return;
      var count = Number(payload.dueCount || 0);
      var nextDueAt = typeof payload.nextDueAt === "string" ? payload.nextDueAt : "";
      sendBridge("due-status", {{
        count: String(Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0),
        next: nextDueAt
      }});
    }}
  }});

  // Intercept OAuth social sign-in calls and capture bearer tokens on email login/logout
  if (typeof window.fetch === "function") {{
    var origFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {{
      try {{
        var reqUrl = typeof input === "string" ? input : (input && input.url) || "";
        if (reqUrl.indexOf("/api/auth/sign-in/social") !== -1 && init && typeof init.body === "string") {{
          var parsed = JSON.parse(init.body);
          if (parsed && typeof parsed.provider === "string" && parsed.provider.trim()) {{
            window.__EVALIA_DESKTOP__.startOAuth(parsed.provider.trim());
            return Promise.resolve(new Response(JSON.stringify({{ redirect: false }}), {{
              status: 200,
              headers: {{ "Content-Type": "application/json" }}
            }}));
          }}
        }}
      }} catch (_) {{}}

      return origFetch(input, init).then(function(res) {{
        try {{
          var resUrl = res.url || (typeof input === "string" ? input : (input && input.url) || "");
          var token = res.headers && res.headers.get("set-auth-token");
          if (token && token.trim()) {{
            sendBridge("session-token", {{ token: token.trim(), instanceId: INSTANCE_ID }});
          }}
          if (resUrl.indexOf("/api/auth/sign-out") !== -1 && res.ok) {{
            sendBridge("session-cleared", {{ instanceId: INSTANCE_ID }});
          }}
          if (resUrl.indexOf("/api/practice/queue") !== -1 && res.ok) {{
            res.clone().json().then(function(data) {{
              if (data && typeof data.totalDue === "number") {{
                var nextDue = (data.queue && data.queue[0] && data.queue[0].dueAt) || "";
                window.__EVALIA_DESKTOP__.reportDueStatus({{ dueCount: data.totalDue, nextDueAt: nextDue }});
              }}
            }}).catch(function() {{}});
          }}
        }} catch (_) {{}}
        return res;
      }});
    }};
  }}

  // Open target=_blank or cross-origin links in the OS default browser
  document.addEventListener("click", function(ev) {{
    var el = ev.target;
    while (el && el.tagName !== "A") {{
      el = el.parentElement;
    }}
    if (!el || !el.href) return;
    try {{
      var targetUrl = new URL(el.href, window.location.href);
      if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") return;
      if (el.target === "_blank" || targetUrl.origin !== ALLOWED_ORIGIN) {{
        ev.preventDefault();
        window.__EVALIA_DESKTOP__.openExternal(targetUrl.toString());
      }}
    }} catch (_) {{}}
  }}, true);

  // Keyboard shortcut Cmd/Ctrl+Shift+M inside workspace -> open Instance Manager
  window.addEventListener("keydown", function(ev) {{
    if ((ev.metaKey || ev.ctrlKey) && ev.shiftKey && ev.key.toLowerCase() === "m") {{
      ev.preventDefault();
      window.__EVALIA_DESKTOP__.openInstanceManager();
    }}
  }});
}})();"#
    )
}

fn handle_bridge_url(app: &AppHandle, url: &Url) {
    let action = url.host_str().unwrap_or_default();
    let params: std::collections::HashMap<String, String> = url
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    match action {
        "oauth-start" => {
            if let Some(provider) = params.get("provider").cloned() {
                let instance_id = params
                    .get("instanceId")
                    .cloned()
                    .or_else(|| store::load_active_instance_id(app));
                if let Some(inst_id) = instance_id {
                    let handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(err) =
                            commands::launch_browser_oauth_flow(&handle, &inst_id, &provider).await
                        {
                            let _ = handle.emit(
                                "evalia://notice",
                                crate::models::DesktopDeepLinkNotice {
                                    kind: "oauth_error".to_string(),
                                    message: err,
                                },
                            );
                        }
                    });
                }
            }
        }
        "open-manager" => {
            show_main_shell(app, "instances");
        }
        "open-quick-capture" => {
            let _ = toggle_quick_capture_window(app, true);
        }
        "open-external" => {
            if let Some(target) = params.get("url") {
                if target.starts_with("https://") || target.starts_with("http://") {
                    let _ = app.opener().open_url(target, None::<&str>);
                }
            }
        }
        "due-status" => {
            let count = params
                .get("count")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(0);
            let next_due = params
                .get("next")
                .filter(|v| !v.trim().is_empty())
                .cloned();
            if let Some(state) = app.try_state::<AppRuntimeState>() {
                if let Ok(mut guard) = state.due_summary.lock() {
                    guard.due_count = count;
                    guard.next_due_at = next_due;
                    guard.last_checked_at = Some(now_iso());
                }
            }
            tray::update_tray_due_status(app);
            emit_state_updated(app);
        }
        "session-token" => {
            if let (Some(token), Some(inst_id)) = (
                params.get("token").filter(|t| !t.trim().is_empty()),
                params
                    .get("instanceId")
                    .cloned()
                    .or_else(|| store::load_active_instance_id(app)),
            ) {
                let _ = secrets::store_token(app, &inst_id, token);
                emit_state_updated(app);
            }
        }
        "session-cleared" => {
            if let Some(inst_id) = params
                .get("instanceId")
                .cloned()
                .or_else(|| store::load_active_instance_id(app))
            {
                secrets::delete_token(app, &inst_id);
                emit_state_updated(app);
            }
        }
        _ => {}
    }
}

pub fn hydrate_workspace_cookie_if_needed(app: &AppHandle, instance_id: &str) {
    let Some(token) = secrets::load_token(app, instance_id) else {
        return;
    };
    let Some(ws) = app.get_webview_window(WORKSPACE_WINDOW_LABEL) else {
        return;
    };

    let cache_key = format!("{instance_id}:{token}");
    if let Some(state) = app.try_state::<AppRuntimeState>() {
        if let Ok(mut hydrated) = state.hydrated_tokens.lock() {
            if hydrated.contains(&cache_key) {
                return;
            }
            hydrated.insert(cache_key);
        }
    }

    let safe_token = serde_json::to_string(&token).unwrap_or_else(|_| "\"\"".to_string());
    let script = format!(
        r#"(function() {{
  try {{
    fetch("/api/client/session", {{
      method: "POST",
      credentials: "include",
      headers: {{ "Authorization": "Bearer " + {safe_token} }}
    }}).then(function(res) {{
      if (res.ok && (window.location.pathname === "/login" || window.location.pathname === "/register")) {{
        window.location.replace("/");
      }}
    }}).catch(function() {{}});
  }} catch (_) {{}}
}})();"#
    );
    let _ = ws.eval(&script);
}

pub async fn open_workspace_window(
    app: &AppHandle,
    instance_id: &str,
    relative_path: &str,
) -> Result<(), String> {
    let instances = store::load_instances(app);
    let instance = instances
        .iter()
        .find(|i| i.id == instance_id)
        .cloned()
        .ok_or_else(|| "Selected Evalia instance was not found.".to_string())?;

    let validated = validate_instance_url(&instance.server_url)?;
    let clean_path = if relative_path.starts_with('/') && !relative_path.starts_with("//") {
        relative_path
    } else {
        "/"
    };

    // Connectivity pre-check so unreachable servers immediately route to the local Offline Fallback UI
    let http = app.state::<AppRuntimeState>().http.clone();
    let health_url = format!("{}/api/health", validated.normalized_url);
    let reachability = http
        .get(&health_url)
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await;

    if let Err(err) = reachability {
        let payload = OfflinePayload {
            instance_id: instance.id.clone(),
            instance_name: instance.name.clone(),
            server_url: validated.normalized_url.clone(),
            reason: err.to_string(),
            occurred_at: now_iso(),
        };
        show_offline_fallback(app, payload);
        return Err(format!("Instance is unreachable: {err}"));
    }

    create_or_focus_workspace_window(app, instances, instance, validated, clean_path)
}

fn create_or_focus_workspace_window(
    app: &AppHandle,
    mut updated_instances: Vec<crate::models::DesktopInstanceRecord>,
    instance: crate::models::DesktopInstanceRecord,
    validated: crate::network::ValidatedInstanceUrl,
    clean_path: &str,
) -> Result<(), String> {
    let state = app.state::<AppRuntimeState>();
    // Clear stale offline payload & update active instance metadata
    if let Ok(mut guard) = state.offline_payload.lock() {
        *guard = None;
    }
    let _ = store::save_active_instance_id(app, Some(&instance.id));

    for item in &mut updated_instances {
        if item.id == instance.id {
            item.last_connected_at = Some(now_iso());
        }
    }
    let _ = store::save_instances(app, &updated_instances);

    let full_url_str = format!("{}{}", validated.normalized_url, clean_path);
    let target_url =
        Url::parse(&full_url_str).map_err(|e| format!("Invalid target workspace URL: {e}"))?;

    let prev_instance = state
        .active_workspace_instance
        .lock()
        .ok()
        .and_then(|g| g.clone());

    // If an existing workspace window is open for a different instance, close and recreate it
    // so its initialization script & allowed origin match the newly selected instance.
    if let Some(existing) = app.get_webview_window(WORKSPACE_WINDOW_LABEL) {
        if prev_instance.as_deref() == Some(instance.id.as_str()) {
            let _ = existing.navigate(target_url);
            let _ = existing.show();
            let _ = existing.unminimize();
            let _ = existing.set_focus();
            if let Some(main) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = main.hide();
            }
            hydrate_workspace_cookie_if_needed(app, &instance.id);
            emit_state_updated(app);
            return Ok(());
        }
        let _ = existing.destroy();
    }

    if let Ok(mut guard) = state.active_workspace_instance.lock() {
        *guard = Some(instance.id.clone());
    }

    let app_version = app.package_info().version.to_string();
    let init_script = build_workspace_init_script(&instance.id, &app_version, &validated.origin);

    let nav_app = app.clone();
    let allowed_origin = validated.origin.clone();
    let load_app = app.clone();
    let load_instance_id = instance.id.clone();

    let title = format!("Evalia — {}", instance.name);
    let ws = WebviewWindowBuilder::new(
        app,
        WORKSPACE_WINDOW_LABEL,
        WebviewUrl::External(target_url),
    )
    .title(title)
    .inner_size(1280.0, 840.0)
    .min_inner_size(900.0, 620.0)
    .center()
    .resizable(true)
    .disable_drag_drop_handler()
    .initialization_script(&init_script)
    .on_navigation(move |nav_url| {
        match nav_url.scheme() {
            "evalia-bridge" => {
                handle_bridge_url(&nav_app, nav_url);
                false
            }
            "evalia" => {
                let uri = nav_url.to_string();
                let handle = nav_app.clone();
                tauri::async_runtime::spawn(async move {
                    commands::handle_incoming_deep_link(&handle, &uri).await;
                });
                false
            }
            "http" | "https" => {
                if nav_url.origin().ascii_serialization() == allowed_origin {
                    true
                } else {
                    let _ = nav_app
                        .opener()
                        .open_url(nav_url.as_str(), None::<&str>);
                    false
                }
            }
            _ => false,
        }
    })
    .on_page_load(move |_webview, payload| {
        if matches!(payload.event(), PageLoadEvent::Finished) {
            hydrate_workspace_cookie_if_needed(&load_app, &load_instance_id);
        }
    })
    .build()
    .map_err(|e| format!("Failed to open remote Evalia workspace: {e}"))?;

    let ws_app = app.clone();
    let ws_win = ws.clone();
    ws.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            let prefs = store::load_preferences(&ws_app);
            if prefs.close_to_tray {
                api.prevent_close();
                let _ = ws_win.hide();
            } else {
                ws_app.exit(0);
            }
        }
    });

    if let Some(main) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = main.hide();
    }

    emit_state_updated(app);

    // Kick off an immediate due-count refresh in the background
    let bg_app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = commands::poll_due_status_and_notify(&bg_app, false).await;
    });

    Ok(())
}

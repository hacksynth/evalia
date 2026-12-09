mod commands;
mod models;
mod network;
mod secrets;
mod state;
mod store;
mod tray;
mod workspace;

use crate::state::AppRuntimeState;
use std::time::Duration;
use tauri::{Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(AppRuntimeState::new())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_deep_link::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
                // Forward evalia:// deep-links received from a second instance into the running app
                let mut handled_deep_link = false;
                for arg in args.iter().skip(1) {
                    if arg.starts_with("evalia://") {
                        handled_deep_link = true;
                        let uri = arg.clone();
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            commands::handle_incoming_deep_link(&handle, &uri).await;
                        });
                    }
                }
                if !handled_deep_link {
                    if let Some(ws) = app.get_webview_window(workspace::WORKSPACE_WINDOW_LABEL) {
                        let _ = ws.show();
                        let _ = ws.unminimize();
                        let _ = ws.set_focus();
                    } else {
                        workspace::show_main_shell(app, "instances");
                    }
                }
            }));
    }

    builder
        .setup(|app| {
            let handle = app.handle().clone();

            // Gracefully initialize updater plugin ONLY when pubkey + endpoints are configured
            #[cfg(desktop)]
            if store::is_updater_configured(&handle) {
                let _ = handle.plugin(tauri_plugin_updater::Builder::new().build());
            }

            // Initialize system tray with dynamic menu & due-card badge
            if let Err(err) = tray::init_tray(&handle) {
                eprintln!("[evalia-desktop] tray init skipped: {err}");
            }

            // Register global Quick Capture shortcut from persisted preferences
            let prefs = store::load_preferences(&handle);
            if let Err(err) =
                commands::register_quick_capture_shortcut(&handle, &prefs.quick_capture_shortcut)
            {
                eprintln!("[evalia-desktop] global shortcut registration warning: {err}");
            }

            // Minimize main shell to tray on close when close_to_tray is enabled
            if let Some(main_win) = handle.get_webview_window(workspace::MAIN_WINDOW_LABEL) {
                let win_app = handle.clone();
                let win_ref = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        let p = store::load_preferences(&win_app);
                        if p.close_to_tray {
                            api.prevent_close();
                            let _ = win_ref.hide();
                        }
                    }
                });
            }

            // Ensure evalia:// deep-link scheme is registered for the current executable on Windows
            // (needed for portable .zip runs where no installer writes HKCU\Software\Classes\evalia)
            #[cfg(target_os = "windows")]
            if let Err(err) = handle.deep_link().register_all() {
                eprintln!("[evalia-desktop] deep-link registration warning: {err}");
            }

            // Handle deep-links received at launch or while running
            if let Ok(Some(urls)) = handle.deep_link().get_current() {
                for url in urls {
                    let uri = url.to_string();
                    let h = handle.clone();
                    tauri::async_runtime::spawn(async move {
                        commands::handle_incoming_deep_link(&h, &uri).await;
                    });
                }
            }
            let dl_handle = handle.clone();
            handle.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    let uri = url.to_string();
                    let h = dl_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        commands::handle_incoming_deep_link(&h, &uri).await;
                    });
                }
            });

            // Background local FSRS review reminder scheduler (zero push server dependency)
            let poll_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                // Initial gentle delay on startup
                tokio::time::sleep(Duration::from_secs(12)).await;
                loop {
                    let _ = commands::poll_due_status_and_notify(&poll_handle, true).await;
                    let interval_min = store::load_preferences(&poll_handle)
                        .reminder_interval_minutes
                        .clamp(5, 240);
                    tokio::time::sleep(Duration::from_secs(interval_min * 60)).await;
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_desktop_state,
            commands::upsert_instance,
            commands::delete_instance,
            commands::set_active_instance,
            commands::save_instance_token,
            commands::clear_instance_token,
            commands::get_instance_token,
            commands::update_preferences,
            commands::open_workspace,
            commands::start_browser_oauth,
            commands::open_quick_capture,
            commands::hide_quick_capture,
            commands::show_instance_manager,
            commands::get_offline_payload,
            commands::refresh_due_status,
            commands::check_for_updates,
            commands::install_available_update,
            commands::proxy_http_request,
            commands::upload_native_source_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Evalia Desktop");
}

use crate::commands;
use crate::state::AppRuntimeState;
use crate::store;
use crate::workspace;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

pub const TRAY_ID: &str = "evalia-tray";
const MENU_OPEN_WORKSPACE: &str = "tray_open_workspace";
const MENU_QUICK_CAPTURE: &str = "tray_quick_capture";
const MENU_SWITCH_INSTANCE: &str = "tray_switch_instance";
const MENU_DUE_STATUS: &str = "tray_due_status";
const MENU_CHECK_UPDATES: &str = "tray_check_updates";
const MENU_QUIT: &str = "tray_quit";

fn build_tray_menu(app: &AppHandle, due_count: usize) -> tauri::Result<Menu<tauri::Wry>> {
    let prefs = store::load_preferences(app);
    let is_en = prefs.locale == "en";

    let open_label = if is_en {
        if due_count > 0 {
            format!("Open Workspace ({due_count} due)")
        } else {
            "Open Workspace".to_string()
        }
    } else if due_count > 0 {
        format!("打开工作台（{due_count} 待复习）")
    } else {
        "打开工作台".to_string()
    };

    let capture_label = if is_en {
        "Quick Capture"
    } else {
        "快速导入资料"
    };
    let switch_label = if is_en {
        "Switch Instance / Settings"
    } else {
        "切换实例与设置"
    };
    let due_label = if is_en {
        if due_count > 0 {
            format!("FSRS Due Today: {due_count}")
        } else {
            "FSRS Queue: All caught up".to_string()
        }
    } else if due_count > 0 {
        format!("今日待复习：{due_count} 张卡片")
    } else {
        "今日待复习：已全部完成".to_string()
    };
    let update_label = if is_en {
        "Check for Updates"
    } else {
        "检查更新"
    };
    let quit_label = if is_en {
        "Quit Evalia"
    } else {
        "退出 Evalia"
    };

    let item_open = MenuItem::with_id(app, MENU_OPEN_WORKSPACE, open_label, true, None::<&str>)?;
    let item_capture =
        MenuItem::with_id(app, MENU_QUICK_CAPTURE, capture_label, true, None::<&str>)?;
    let item_switch =
        MenuItem::with_id(app, MENU_SWITCH_INSTANCE, switch_label, true, None::<&str>)?;
    let item_due = MenuItem::with_id(app, MENU_DUE_STATUS, due_label, false, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let item_quit = MenuItem::with_id(app, MENU_QUIT, quit_label, true, None::<&str>)?;

    if store::is_updater_configured(app) {
        let item_update =
            MenuItem::with_id(app, MENU_CHECK_UPDATES, update_label, true, None::<&str>)?;
        Menu::with_items(
            app,
            &[
                &item_open,
                &item_capture,
                &item_switch,
                &sep1,
                &item_due,
                &item_update,
                &sep2,
                &item_quit,
            ],
        )
    } else {
        Menu::with_items(
            app,
            &[
                &item_open,
                &item_capture,
                &item_switch,
                &sep1,
                &item_due,
                &sep2,
                &item_quit,
            ],
        )
    }
}

pub fn init_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_tray_menu(app, 0)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Evalia")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN_WORKSPACE => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(active_id) = store::load_active_instance_id(&handle) {
                        let _ = workspace::open_workspace_window(&handle, &active_id, "/").await;
                    } else {
                        workspace::show_main_shell(&handle, "instances");
                    }
                });
            }
            MENU_QUICK_CAPTURE => {
                let _ = workspace::toggle_quick_capture_window(app, true);
            }
            MENU_SWITCH_INSTANCE => {
                workspace::show_main_shell(app, "instances");
            }
            MENU_CHECK_UPDATES => {
                workspace::show_main_shell(app, "settings");
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = commands::run_update_check(&handle).await;
                });
            }
            MENU_QUIT => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(ws) = app.get_webview_window(workspace::WORKSPACE_WINDOW_LABEL) {
                    let _ = ws.show();
                    let _ = ws.unminimize();
                    let _ = ws.set_focus();
                } else {
                    workspace::show_main_shell(app, "instances");
                }
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn update_tray_due_status(app: &AppHandle) {
    let due_count = app
        .try_state::<AppRuntimeState>()
        .map(|s| s.due_snapshot().due_count)
        .unwrap_or(0);

    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let tooltip = if due_count > 0 {
            format!("Evalia — {due_count} cards due")
        } else {
            "Evalia".to_string()
        };
        let _ = tray.set_tooltip(Some(tooltip));
        if let Ok(menu) = build_tray_menu(app, due_count) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

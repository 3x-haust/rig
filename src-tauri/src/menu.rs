use std::collections::HashMap;

use parking_lot::Mutex;
use serde::Deserialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Wry};

pub const EVENT_MENU: &str = "menu://action";

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum MenuNode {
    Submenu { id: String, text: String, items: Vec<MenuNode> },
    Item {
        id: String,
        text: String,
        #[serde(default)]
        accel: Option<String>,
        #[serde(default)]
        enabled: Option<bool>,
        #[serde(default)]
        checked: Option<bool>,
    },
    Separator,
    Predefined { item: String },
}

#[derive(Debug, Clone, Deserialize)]
pub struct MenuItemState {
    pub id: String,
    pub text: Option<String>,
    pub enabled: Option<bool>,
    pub checked: Option<bool>,
}

#[allow(dead_code)]
enum Handle {
    Item(MenuItem<Wry>),
    Check(CheckMenuItem<Wry>),
    Sub(Submenu<Wry>),
}

#[derive(Default)]
pub struct MenuState {
    items: Mutex<HashMap<String, Handle>>,
}

pub fn emit_action(app: &AppHandle, id: &str) {
    let _ = app.emit(EVENT_MENU, id.to_string());
}

fn predefined(app: &AppHandle, item: &str) -> tauri::Result<Option<PredefinedMenuItem<Wry>>> {
    Ok(Some(match item {
        "about" => PredefinedMenuItem::about(app, Some("RIG에 관하여"), None)?,
        "services" => PredefinedMenuItem::services(app, Some("서비스"))?,
        "hide" => PredefinedMenuItem::hide(app, Some("RIG 가리기"))?,
        "hideOthers" => PredefinedMenuItem::hide_others(app, Some("기타 가리기"))?,
        "showAll" => PredefinedMenuItem::show_all(app, Some("모두 보기"))?,
        "quit" => PredefinedMenuItem::quit(app, Some("RIG 종료"))?,
        "minimize" => PredefinedMenuItem::minimize(app, Some("최소화"))?,
        "zoom" => PredefinedMenuItem::maximize(app, Some("확대/축소"))?,
        "bringAllToFront" => PredefinedMenuItem::bring_all_to_front(app, Some("모두 앞으로"))?,
        "fullscreen" => PredefinedMenuItem::fullscreen(app, Some("전체 화면"))?,
        "cut" => PredefinedMenuItem::cut(app, Some("잘라내기"))?,
        "copy" => PredefinedMenuItem::copy(app, Some("복사"))?,
        "paste" => PredefinedMenuItem::paste(app, Some("붙여넣기"))?,
        "selectAll" => PredefinedMenuItem::select_all(app, Some("모두 고르기"))?,
        _ => return Ok(None),
    }))
}

fn fill(app: &AppHandle, sub: &Submenu<Wry>, nodes: &[MenuNode], map: &mut HashMap<String, Handle>) -> tauri::Result<()> {
    for n in nodes {
        match n {
            MenuNode::Submenu { id, text, items } => {
                let s = Submenu::with_id(app, id, text, true)?;
                fill(app, &s, items, map)?;
                sub.append(&s)?;
                map.insert(id.clone(), Handle::Sub(s));
            }
            MenuNode::Item { id, text, accel, enabled, checked } => {
                let on = enabled.unwrap_or(true);
                match checked {
                    Some(c) => {
                        let it = CheckMenuItem::with_id(app, id, text, on, *c, accel.as_deref())?;
                        sub.append(&it)?;
                        map.insert(id.clone(), Handle::Check(it));
                    }
                    None => {
                        let it = MenuItem::with_id(app, id, text, on, accel.as_deref())?;
                        sub.append(&it)?;
                        map.insert(id.clone(), Handle::Item(it));
                    }
                }
            }
            MenuNode::Separator => sub.append(&PredefinedMenuItem::separator(app)?)?,
            MenuNode::Predefined { item } => {
                if let Some(p) = predefined(app, item)? {
                    sub.append(&p)?;
                }
            }
        }
    }
    Ok(())
}

fn build(app: &AppHandle, nodes: &[MenuNode]) -> tauri::Result<HashMap<String, Handle>> {
    let menu = Menu::new(app)?;
    let mut map = HashMap::new();
    for n in nodes {
        if let MenuNode::Submenu { id, text, items } = n {
            let s = Submenu::with_id(app, id, text, true)?;
            fill(app, &s, items, &mut map)?;
            menu.append(&s)?;
            map.insert(id.clone(), Handle::Sub(s));
        }
    }
    app.set_menu(menu)?;
    Ok(map)
}

pub fn default_menu(app: &AppHandle) -> tauri::Result<()> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let pre = |item: &str| MenuNode::Predefined { item: item.into() };
    let nodes = vec![
        MenuNode::Submenu { id: "app".into(), text: "RIG".into(), items: vec![pre("about"), MenuNode::Separator, pre("hide"), pre("hideOthers"), pre("showAll"), MenuNode::Separator, pre("quit")] },
        MenuNode::Submenu { id: "edit".into(), text: "편집".into(), items: vec![pre("cut"), pre("copy"), pre("paste"), pre("selectAll")] },
        MenuNode::Submenu { id: "window".into(), text: "창".into(), items: vec![pre("minimize"), pre("zoom")] },
    ];
    build(app, &nodes).map(|_| ())
}

#[tauri::command]
pub fn menu_set(app: AppHandle, state: tauri::State<'_, MenuState>, menu: Vec<MenuNode>) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let map = build(&app, &menu).map_err(|e| e.to_string())?;
    *state.items.lock() = map;
    Ok(())
}

#[tauri::command]
pub fn menu_update(state: tauri::State<'_, MenuState>, items: Vec<MenuItemState>) -> Result<(), String> {
    let map = state.items.lock();
    for s in items {
        let Some(h) = map.get(&s.id) else { continue };
        let r = match h {
            Handle::Item(i) => s.text.as_ref().map(|t| i.set_text(t)).transpose().and(s.enabled.map(|e| i.set_enabled(e)).transpose()).map(|_| ()),
            Handle::Check(i) => s
                .text
                .as_ref()
                .map(|t| i.set_text(t))
                .transpose()
                .and(s.enabled.map(|e| i.set_enabled(e)).transpose())
                .and(s.checked.map(|c| i.set_checked(c)).transpose())
                .map(|_| ()),
            Handle::Sub(i) => s.text.as_ref().map(|t| i.set_text(t)).transpose().and(s.enabled.map(|e| i.set_enabled(e)).transpose()).map(|_| ()),
        };
        r.map_err(|e| e.to_string())?;
    }
    Ok(())
}

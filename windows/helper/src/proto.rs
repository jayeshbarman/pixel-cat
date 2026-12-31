//! The messages, one JSON object per line. Keep in step with
//! windows/src/helperLink.js. All coordinates are physical pixels.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && x <= self.x + self.width && y >= self.y && y <= self.y + self.height
    }
}

/// The text caret: x/y is the top of its line. `eob` says whether everything
/// after it is blank; left out when the app doesn't tell.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Caret {
    pub x: i32,
    pub y: i32,
    pub height: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub eob: Option<bool>,
    pub win: Rect,
}

#[derive(Debug, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum Event {
    Ready,
    Input { kind: &'static str },
    Typed { caret: Caret },
    Moved { id: u64, x: i32, y: i32 },
    State { fullscreen: bool },
    Zones { rects: Vec<Rect> },
}

#[derive(Debug, PartialEq, Deserialize)]
#[serde(tag = "cmd", rename_all = "lowercase")]
pub enum Command {
    Move { id: u64, x: i32, y: i32 },
    Zones,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn json(e: Event) -> String {
        serde_json::to_string(&e).unwrap()
    }

    #[test]
    fn events_look_the_way_the_app_expects() {
        let win = Rect { x: 1, y: 2, width: 3, height: 4 };
        assert_eq!(json(Event::Ready), r#"{"t":"ready"}"#);
        assert_eq!(json(Event::Input { kind: "key" }), r#"{"t":"input","kind":"key"}"#);
        assert_eq!(json(Event::Moved { id: 7, x: -5, y: 6 }), r#"{"t":"moved","id":7,"x":-5,"y":6}"#);
        assert_eq!(json(Event::State { fullscreen: true }), r#"{"t":"state","fullscreen":true}"#);
        assert_eq!(
            json(Event::Zones { rects: vec![win] }),
            r#"{"t":"zones","rects":[{"x":1,"y":2,"width":3,"height":4}]}"#
        );
        let caret = Caret { x: 10, y: 20, height: 18, eob: Some(false), win };
        assert_eq!(
            json(Event::Typed { caret: caret.clone() }),
            r#"{"t":"typed","caret":{"x":10,"y":20,"height":18,"eob":false,"win":{"x":1,"y":2,"width":3,"height":4}}}"#
        );
        assert!(!json(Event::Typed { caret: Caret { eob: None, ..caret } }).contains("eob"));
    }

    #[test]
    fn commands_from_the_app_are_understood() {
        let parse = |s| serde_json::from_str::<Command>(s);
        assert_eq!(
            parse(r#"{"cmd":"move","id":1,"x":10,"y":-20}"#).unwrap(),
            Command::Move { id: 1, x: 10, y: -20 }
        );
        assert_eq!(parse(r#"{"cmd":"zones"}"#).unwrap(), Command::Zones);
        assert!(parse(r#"{"cmd":"selfdestruct"}"#).is_err());
        assert!(parse("nonsense").is_err());
    }
}

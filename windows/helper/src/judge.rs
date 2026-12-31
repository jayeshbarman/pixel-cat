//! What counts as text on screen? Pure logic, tested on any system.

/// UI Automation control types (UIA_*ControlTypeId).
const EDIT: i32 = 50004;
const TEXT: i32 = 50020;
const DOCUMENT: i32 = 50030;

/// Places people type in: text fields, documents, Windows Terminal.
pub fn is_text(kind: i32, class: &str) -> bool {
    kind == EDIT || kind == DOCUMENT || (kind == TEXT && class == "TermControl")
}

/// Text to read rather than to type in. Only looked for inside web pages,
/// where it stands for the paragraphs that textZones.js avoids on Linux.
pub fn is_words(kind: i32) -> bool {
    kind == TEXT
}

/// A web page being read. Browsers call it a document, but most of it is not
/// text, so it must be looked into. `read_only` is None when the app doesn't
/// say; Word doesn't either, so then only the name browsers use will do.
pub fn is_page(kind: i32, id: &str, read_only: Option<bool>) -> bool {
    kind == DOCUMENT && read_only.unwrap_or(id == "RootWebArea")
}

/// Browsers hide the accessibility caret by taking away its width; the place
/// it still reports is where somebody typed earlier.
pub fn is_shown(width: i32, height: i32) -> bool {
    width > 0 && height > 0
}

#[cfg(test)]
mod tests {
    use super::*;

    const PANE: i32 = 50033;

    #[test]
    fn fields_documents_and_windows_terminal_are_text() {
        assert!(is_text(EDIT, ""));
        assert!(is_text(DOCUMENT, "_WwG")); // Word
        assert!(is_text(TEXT, "TermControl"));
        assert!(!is_text(TEXT, "")); // a label
        assert!(!is_text(PANE, "TermControl"));
        assert!(is_words(TEXT));
        assert!(!is_words(PANE));
    }

    #[test]
    fn a_web_page_is_looked_into_not_avoided_whole() {
        assert!(is_page(DOCUMENT, "", Some(true)));
        assert!(is_page(DOCUMENT, "RootWebArea", Some(true)));
        assert!(is_page(DOCUMENT, "RootWebArea", None));
    }

    #[test]
    fn a_document_one_can_type_in_is_not_a_page() {
        assert!(!is_page(DOCUMENT, "", Some(false))); // Notepad
        assert!(!is_page(DOCUMENT, "", None)); // Word says nothing about it
        assert!(!is_page(DOCUMENT, "RootWebArea", Some(false))); // an editor in a page
        assert!(!is_page(EDIT, "", Some(true))); // a read-only field is still text
    }

    #[test]
    fn a_caret_without_size_is_hidden() {
        assert!(is_shown(1, 18));
        assert!(!is_shown(0, 18)); // Chrome, when the focus leaves the text
        assert!(!is_shown(1, 0));
    }
}

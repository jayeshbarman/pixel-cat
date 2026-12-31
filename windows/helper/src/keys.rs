//! Is this key press typing? Pure logic, tested on any system.
//!
//! This is the only place that looks at which key was pressed, and all it
//! returns is yes or no. Nothing else about the key is kept or passed on.

/// Which modifier keys are down.
#[derive(Clone, Copy, Default, Debug)]
pub struct Mods {
    pub ctrl: bool,
    pub left_alt: bool,
    pub right_alt: bool,
    pub win: bool,
}

/// Would this key, pressed with these modifiers, change the text?
/// `vk` is a Windows virtual-key code.
pub fn is_typing(vk: u16, mods: Mods) -> bool {
    // Windows reports AltGr as left Ctrl + right Alt; those two together type
    // characters, any other modifier makes it a shortcut.
    let altgr = mods.ctrl && mods.right_alt;
    if mods.win || mods.left_alt || (!altgr && (mods.ctrl || mods.right_alt)) {
        return false;
    }
    matches!(vk,
        0x08 | 0x0D | 0x20 | 0x2E      // Backspace, Enter, space, Delete
        | 0x30..=0x39 | 0x41..=0x5A    // 0-9, A-Z
        | 0x60..=0x6F                  // number pad
        | 0xBA..=0xC0 | 0xDB..=0xDF    // punctuation
        | 0xE2                         // the extra key on European keyboards
        | 0xE5 | 0xE7                  // input methods, touch keyboard, emoji
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONE: Mods = Mods { ctrl: false, left_alt: false, right_alt: false, win: false };

    #[test]
    fn letters_digits_and_punctuation_are_typing() {
        // A Z 0 9 space ; / [ ' and the extra key on European keyboards
        for vk in [0x41, 0x5A, 0x30, 0x39, 0x20, 0xBA, 0xBF, 0xDB, 0xDE, 0xE2] {
            assert!(is_typing(vk, NONE), "{vk:#x}");
        }
    }

    #[test]
    fn enter_backspace_delete_and_the_number_pad_are_typing() {
        for vk in [0x0D, 0x08, 0x2E, 0x60, 0x69, 0x6A, 0x6B, 0x6D, 0x6E, 0x6F] {
            assert!(is_typing(vk, NONE), "{vk:#x}");
        }
    }

    #[test]
    fn input_methods_and_touch_keyboards_are_typing() {
        assert!(is_typing(0xE5, NONE)); // VK_PROCESSKEY: Hindi, Chinese, Japanese...
        assert!(is_typing(0xE7, NONE)); // VK_PACKET: emoji panel, touch keyboard
    }

    #[test]
    fn navigation_function_media_and_modifier_keys_are_not() {
        // Tab Esc PgUp Left Down Insert F1 F12 Shift Ctrl Alt CapsLock Win VolumeUp
        for vk in [
            0x09, 0x1B, 0x21, 0x25, 0x28, 0x2D, 0x70, 0x7B, 0x10, 0x11, 0x12, 0x14, 0x5B, 0xAF,
        ] {
            assert!(!is_typing(vk, NONE), "{vk:#x}");
        }
    }

    #[test]
    fn shortcuts_are_not_typing() {
        assert!(!is_typing(0x43, Mods { ctrl: true, ..NONE })); // Ctrl+C
        assert!(!is_typing(0x46, Mods { left_alt: true, ..NONE })); // Alt+F
        assert!(!is_typing(0x46, Mods { right_alt: true, ..NONE })); // right Alt, US keyboard
        assert!(!is_typing(0x45, Mods { win: true, ..NONE })); // Win+E
        assert!(!is_typing(0x4B, Mods { ctrl: true, left_alt: true, ..NONE })); // Ctrl+Alt+K
    }

    #[test]
    fn altgr_characters_are_typing() {
        // Windows reports AltGr as left Ctrl + right Alt.
        assert!(is_typing(0x45, Mods { ctrl: true, right_alt: true, ..NONE })); // AltGr+E = €
    }
}

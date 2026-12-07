//! Supported UI languages.

/// Bahasa UI yang didukung; harus sama dengan `src/i18n/locales/index.ts`.
pub const LANGUAGES: [&str; 2] = ["en", "id"];

pub fn valid_language(code: &str) -> bool {
    LANGUAGES.contains(&code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_supported_languages_are_accepted() {
        assert!(valid_language("en") && valid_language("id"));
        for bad in ["", "EN", "fr", "en-US", "id ", "../x"] {
            assert!(!valid_language(bad), "{bad}");
        }
    }
}

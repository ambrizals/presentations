//! Test-only helpers shared with other contexts' tests.

use crate::deck::application::create::create;
use crate::library::infrastructure::decks_registry::Decks;
use std::path::Path;

/// Create a deck in `parent` and register it; returns the id.
pub(crate) fn create_registered(decks: &Decks, parent: &Path, title: &str, lang: &str) -> String {
    let dir = create(parent, title, lang).unwrap();
    decks.register(&dir).unwrap().0
}

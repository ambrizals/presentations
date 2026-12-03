use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Presentation {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub author: Option<String>,
    pub date: Option<String>,
    /// Path relatif terhadap folder presentasi (mis. "cover.png").
    pub thumbnail: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct Meta {
    title: Option<String>,
    description: Option<String>,
    author: Option<String>,
    date: Option<String>,
    thumbnail: Option<String>,
}

/// Ambil isi `<title>` dari HTML (case-insensitive), tanpa dependensi parser.
pub fn extract_title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let open_end = lower[start..].find('>')? + start + 1;
    let close = lower[open_end..].find("</title>")? + open_end;
    let t = html[open_end..close].trim();
    if t.is_empty() { None } else { Some(t.to_string()) }
}

fn non_empty(s: Option<String>) -> Option<String> {
    s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

/// Baca satu folder presentasi. `None` jika tidak ada `index.html`.
pub fn read_presentation(dir: &Path) -> Option<Presentation> {
    let index = dir.join("index.html");
    if !index.is_file() {
        return None;
    }
    let id = dir.file_name()?.to_string_lossy().into_owned();

    // meta.json rusak/tidak ada tidak boleh menggagalkan listing.
    let meta: Meta = fs::read_to_string(dir.join("meta.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let title = non_empty(meta.title)
        .or_else(|| fs::read_to_string(&index).ok().and_then(|h| extract_title(&h)))
        .unwrap_or_else(|| id.clone());

    Some(Presentation {
        id,
        title,
        description: non_empty(meta.description),
        author: non_empty(meta.author),
        date: non_empty(meta.date),
        thumbnail: non_empty(meta.thumbnail),
    })
}

/// Scan sub-folder langsung dari `root`; folder tersembunyi (diawali '.') dilewati.
pub fn scan(root: &Path) -> std::io::Result<Vec<Presentation>> {
    let mut list = Vec::new();
    for entry in fs::read_dir(root)? {
        let path = entry?.path();
        let hidden = path
            .file_name()
            .map(|n| n.to_string_lossy().starts_with('.'))
            .unwrap_or(true);
        if hidden || !path.is_dir() {
            continue;
        }
        if let Some(p) = read_presentation(&path) {
            list.push(p);
        }
    }
    list.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn write(dir: &Path, name: &str, content: &str) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join(name), content).unwrap();
    }

    #[test]
    fn title_extraction() {
        assert_eq!(extract_title("<html><TITLE> Hi </TITLE>"), Some("Hi".into()));
        assert_eq!(extract_title("<title></title>"), None);
        assert_eq!(extract_title("<p>x</p>"), None);
    }

    #[test]
    fn meta_wins_then_html_title_then_folder_name() {
        let root = tempdir().unwrap();
        let a = root.path().join("a");
        write(&a, "index.html", "<title>From HTML</title>");
        write(&a, "meta.json", r#"{"title":"From Meta","author":"Me"}"#);
        let b = root.path().join("b");
        write(&b, "index.html", "<title>From HTML</title>");
        let c = root.path().join("c");
        write(&c, "index.html", "<p>no title</p>");
        // meta.json rusak -> fallback
        write(&c, "meta.json", "{ not json");

        let list = scan(root.path()).unwrap();
        let titles: Vec<_> = list.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(titles, vec!["c", "From HTML", "From Meta"]);
        assert_eq!(list[2].author.as_deref(), Some("Me"));
    }

    #[test]
    fn skips_folders_without_index_hidden_and_files() {
        let root = tempdir().unwrap();
        write(&root.path().join("empty"), "notes.txt", "x");
        write(&root.path().join(".hidden"), "index.html", "<title>h</title>");
        write(root.path(), "index.html", "<title>root file</title>");
        assert!(scan(root.path()).unwrap().is_empty());
    }
}

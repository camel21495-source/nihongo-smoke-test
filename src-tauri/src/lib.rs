use std::path::Path;
use tauri_plugin_opener::OpenerExt;

#[cfg(mobile)]
use tauri::Manager;

#[cfg(not(mobile))]
use tauri_plugin_dialog::DialogExt;

/// 仅允许通过系统默认浏览器打开 http/https 外链，防止 App 主窗口跳走
#[tauri::command]
fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("仅支持打开 http/https 外部链接".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("打开外部链接失败: {e}"))
}

/// 跨端导出文本文件（.json / .md），替代 WebView 中易静默失效的 <a download>
#[tauri::command]
async fn export_text_file(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<Option<String>, String> {
    // 清洗文件名，防止路径穿越
    let safe_name = Path::new(&filename)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .unwrap_or("export.txt")
        .to_string();

    #[cfg(not(mobile))]
    {
        let app_handle = app.clone();
        let saved = tauri::async_runtime::spawn_blocking(move || -> Result<Option<String>, String> {
            let picked = app_handle
                .dialog()
                .file()
                .set_file_name(&safe_name)
                .blocking_save_file();

            let Some(file_path) = picked else {
                return Ok(None);
            };
            let path = file_path
                .into_path()
                .map_err(|e| format!("解析保存路径失败: {e}"))?;
            std::fs::write(&path, content.as_bytes())
                .map_err(|e| format!("写入文件失败: {e}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        })
        .await
        .map_err(|e| format!("导出任务异常: {e}"))??;
        return Ok(saved);
    }

    #[cfg(mobile)]
    {
        let base_dir = app
            .path()
            .download_dir()
            .or_else(|_| app.path().app_data_dir())
            .map_err(|e| format!("获取导出目录失败: {e}"))?;
        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("创建导出目录失败: {e}"))?;
        let target = base_dir.join(&safe_name);
        std::fs::write(&target, content.as_bytes())
            .map_err(|e| format!("写入文件失败: {e}"))?;
        Ok(Some(target.to_string_lossy().to_string()))
    }
}

// Tauri 2 移动端与桌面端共用入口
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_tts::init());

    #[cfg(not(mobile))]
    let builder = builder.plugin(tauri_plugin_dialog::init());

    builder
        .invoke_handler(tauri::generate_handler![open_external_url, export_text_file])
        .run(tauri::generate_context!())
        .expect("启动 Tauri 应用时发生错误");
}

// Windows Release 模式下隐藏控制台黑窗
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    nihongo_smoke_test_lib::run()
}

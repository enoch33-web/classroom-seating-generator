"""
萬用教室分組座位生成器：Windows 桌面版封裝程式（基於 pywebview + Edge WebView2）
"""

import os
import socket
import sys
import webview


DEFAULT_PORT = 48765


def get_resource_dir():
    """取得靜態網頁資源根目錄（相容 PyInstaller 單檔解壓路徑 _MEIPASS）。"""
    if hasattr(sys, "_MEIPASS"):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))


def pick_http_port(preferred_port=DEFAULT_PORT):
    """優先使用固定埠號以維持 localStorage 同源持久化；若遭佔用則自動配置空閒埠。"""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind(("127.0.0.1", preferred_port))
        return preferred_port
    except OSError:
        return 0
    finally:
        sock.close()


def get_storage_dir():
    """取得 WebView2 本機資料保存目錄，確保重新開啟程式後班級存檔仍在。"""
    base_dir = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    storage_dir = os.path.join(base_dir, "ClassroomSeatingGenerator", "webview_data")
    os.makedirs(storage_dir, exist_ok=True)
    return storage_dir


def main():
    resource_dir = get_resource_dir()
    index_path = os.path.join(resource_dir, "index.html")
    if not os.path.exists(index_path):
        raise FileNotFoundError(f"找不到前端入口檔案：{index_path}")

    port = pick_http_port()
    storage_dir = get_storage_dir()

    webview.create_window(
        title="萬用教室分組座位生成器",
        url=index_path,
        width=1366,
        height=820,
        min_size=(390, 640),
        maximized=True,
        background_color="#F0F4F8",
    )
    webview.start(
        http_server=True,
        http_port=port,
        private_mode=False,
        storage_path=storage_dir,
    )


if __name__ == "__main__":
    main()

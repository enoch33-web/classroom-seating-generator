# 萬用教室分組座位生成器（拖曳排位 × 自動就近圍桌引導）

適用一般教室投影、大尺寸觸控電子白板，以及平板／手機觸控操作的通用分組排桌工具。可先以滑鼠或手指自由拖動設定班級原始座位，再依目標組數（2～12 組）一鍵演算「就近圍桌」最佳排法、移動導引線與下課復原口訣。

## 核心功能

- **自由拖曳設定原始座位**：支援自訂矩陣（`4×6`、`5×5`、`5×6`、`6×6` 或任意 `1~10` 排×列）、滑鼠／觸控拖曳微調、格線吸附、雙擊空白處新增座位、重編 `排-列` 座標。
- **自動平衡分組與就近圍桌演算法**：多起點 K-Means++ 平衡分群 + 2-opt 空間優化 + 島嶼防重疊推擠 + 組內最短移動配對，並自動生成各組搬桌與下課復原口訣。
- **課堂投影與微調模式**：支援原位認組、分組圍坐動畫（含貝茲曲線移動導引線）、下課復原（30 秒倒數）、單組高亮、循環演示、微調桌位（拖曳／旋轉 90°／改組）與全螢幕快捷鍵。
- **多班級存檔與備份**：支援瀏覽器本機多班級存檔與 JSON 匯出／匯入。
- **多裝置響應式介面**：依 Stitch `Classroom Clarity` 設計系統打造，支援桌面投影雙欄佈局、平板側邊抽屜與手機底部觸控導覽列／Bottom Sheet。

## 使用方式

### 1. 線上版（Vercel）
- https://classroom-seating-generator.vercel.app

### 2. Windows 單檔免安裝版（`.exe`）
- 前往本專案 [GitHub Releases](../../releases) 下載最新 `ClassroomSeatingGenerator-*-win64.exe`，雙擊即可執行（內建 Edge WebView2 視窗，免安裝 Python 或瀏覽器設定）。

### 3. 本地離線網頁開啟
- 下載原始碼後，直接雙擊 `index.html` 即可於任意瀏覽器離線使用（無外部 CDN 相依）。

## 自行編譯 Windows `.exe`

需具備 Python 3.10+（Windows 10/11 內建 Edge WebView2 Runtime）：

```powershell
pip install -r requirements-desktop.txt
.\build_exe.ps1
```

編譯完成之執行檔位於 `dist\ClassroomSeatingGenerator.exe`。

## GitHub Actions 自動發布

推送 `v*` 標籤（例如 `git tag v1.0.1 && git push origin v1.0.1`）將自動於 `windows-latest` 環境打包 `ClassroomSeatingGenerator.exe` 並附加至對應 Release。

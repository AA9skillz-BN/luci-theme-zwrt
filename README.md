# luci-theme-zwrt

**ZWRT 专用固件 LuCI 旗舰主题（Architectural Aurora Glass · 极光玻璃）**

一款面向 ImmortalWrt / OpenWrt（LuCI 24.10+ / master，ucode 模板引擎）的原创、轻量、单包自包含主题。不依赖特定机型，零外部随机图源与第三方版权素材，100% 离线运行。

## 设计与功能亮点

- **单容器通透画布（零「卡片套卡片」、零下拉裁剪）**：全页仅 `.zw-view` 绘制毛玻璃底板、顶缘光带与景深阴影，刻意不设 `backdrop-filter` / `overflow: hidden`，确保原生 LuCI `.cbi-dropdown`、组合按钮、气泡与模态框永不裁剪；内部 CBI 表单与表格保持清晰扁平层级。
- **双模极光几何画布**：默认内置纯 CSS 几何微网格与随主题色联动的流动极光丝带，支持浅色「瓷光雾面」与深色「深邃钛夜」，可一键在 `跟随系统 / 浅色 / 深色` 间循环切换。
- **五色硬件质感强调色**：内置 **钛光蓝（Titanium Blue）**、**极光青（Aurora Teal）**、**星云紫（Nebula Violet）**、**翡翠玉（Jade Emerald）**、**香槟金（Champagne Gold）**，登录页与后台设置页均可零延迟实时切换。
- **居中光学毛玻璃登录页**：独立极简居中单窗光学磨砂登录卡片，支持记住用户名、密码显隐切换与右上角悬浮外观预览胶囊，完整兼容 LuCI 原生认证与 2FA 扩展字段。
- **内置轻量主题与壁纸管理（`系统 → ZWRT 主题设置`）**：
  - 独立配置 **桌面端 (PC)** 与 **移动端 (Mobile)** 壁纸；
  - 支持通过 LuCI 官方 `/cgi-bin/cgi-upload` 本地上传壁纸（JPG/PNG/WEBP/GIF，单图上限 12 MB）或使用 HTTP(S) 图片直链；
  - 支持单层模糊引擎的 **遮罩浓度（0–85%）** 与 **模糊半径（0–32 px）** 实时滑块预览；
  - 内置 `/lib/upgrade/keep.d/luci-theme-zwrt`，系统升级自动保留 `/etc/config/zwrt` 与本地壁纸库。
- **`⌘K` / `Ctrl+K` 全局快捷跳转**：侧栏与移动端均支持模糊检索全部已授权 LuCI 菜单与子页面。
- **防火墙安全概览（`网络 → 防火墙 → 安全概览`）**：基于 `fw4` UCI 与实时接口状态的只读安全审计，自动识别外网暴露端口（SSH / Telnet / HTTP / RDP / SMB 等）、外网入站/转发策略风险、未绑定防火墙区域的活跃上行接口（如 5G 蜂窝 `fm350`）、公网开放清单、区域可达性卡片与 `fw4` 将忽略的异常/停用规则，零额外 ACL 授权。
- **交互式 nftables 数据包流向图（`状态 → 防火墙`）**：渐进式增强原生页面，顶部支持一键切换「数据包流向图 / 原始规则表」，以 Netfilter 管线展示钩子阶段与优先级链，支持实时检索、Flowtable 加速状态查看，以及点击 `JUMP / GOTO` 内联展开目标子链。
- **双模矢量图标与原生防火墙样式精修**：内置 28 套浅色/深色自适应架构矢量图标替换 LuCI 传统网络/端口/信号图标，同时优化原生防火墙区域徽标、跨区转发箭头与暗色对比度。
- **动态资源版本戳**：后端自动扫描静态资源 `mtime` 生成 `?v=` 缓存戳并同步写入 `L.env.resource_version`，主题升级后无需手动强刷。
- **原生兼容 Aurora CSS 变量**：完整桥接 `--surface` / `--hairline` / `--brand` / `data-darkmode` 等语义变量，兼容 `luci-app-ap3000m-dash` 等现代 LuCI 仪表盘应用。

## 界面预览

| 深色登录页（钛光蓝） | 浅色登录页（瓷光雾面） |
| :---: | :---: |
| ![Login Dark](docs/screenshots/login-dark.png) | ![Login Light](docs/screenshots/login-light.png) |

| 原生 LuCI 系统设置 | ZWRT 主题与壁纸设置 |
| :---: | :---: |
| ![System Dark](docs/screenshots/system-dark.png) | ![ZWRT Settings](docs/screenshots/settings-zwrt.png) |

## 编译集成（OpenWrt / ImmortalWrt）

本仓库根目录即为标准 OpenWrt 软件包（自包含 `package.mk`，无需额外 feed 或 `luci.mk` 补丁），依赖仅需 `+luci-base +rpcd-mod-ucode`：

```bash
# 1. 拉取到源码树 package/ 目录
git clone --depth=1 https://github.com/AA9skillz-BN/luci-theme-zwrt.git package/luci-theme-zwrt

# 2. 在 .config 或 menuconfig 中启用
echo "CONFIG_PACKAGE_luci-theme-zwrt=y" >> .config

# 3. 单独编译主题包（或随整机固件一起编译）
make package/luci-theme-zwrt/compile V=s
```

### 在 `OpenWRT-CI` 中作为默认主题

在工作流中将 `WRT_THEME` 设为 `zwrt`，并在 `Profiles/packages.lock.json` 中锁定本仓库即可随全机型自动构建与更新。

## UCI 配置参考（`/etc/config/zwrt`）

```uci
config zwrt 'theme'
	option mode 'system'              # system | light | dark
	option accent 'blue'              # blue | teal | violet | emerald | amber
	option wallpaper_enabled '1'      # 1 | 0
	option overlay '0.30'             # 0.00 - 0.85
	option blur '14'                  # 0 - 32 (px)
	option pc_wallpaper ''            # /www/luci-static/zwrt/wallpapers/ 下的文件名
	option pc_url ''                  # http(s):// 直链壁纸（优先级低于本地已选壁纸）
	option mobile_wallpaper ''        # 移动端本地壁纸文件名
	option mobile_url ''              # 移动端直链壁纸
```

## 致谢与许可

- 架构设计参考了 [luci-theme-mint](https://github.com/LianXia233/luci-theme-mint) 的单容器画布与动态缓存戳理念，所有代码、视觉与图形资产均为 ZWRT 原创。
- 本项目基于 [MIT License](LICENSE) 开源。

# OC 渲染监测网页模板

在渲染电脑上查看 JPG 和 EXR 序列的进度。网页每 5 秒刷新，显示总进度、各镜头计数、最新 JPG、输出盘剩余空间及 Octane 日志中的帧号和采样进度。

## 套用到新项目

1. 在 GitHub 选择 **Use this template** → **Create a new repository**。
2. 将新仓库克隆到渲染电脑，准备 Node.js 22 或更新版本。
3. 复制 `config.example.json` 为 `config.local.json`，填入项目资料。
4. 在仓库目录运行下面的命令。

   ```sh
   node server.mjs config.local.json
   ```

5. 在渲染电脑打开 [本机监测页](http://127.0.0.1:18765/)。端口可在配置中修改。关闭命令窗口会停止监测网页。

## 配置

| 字段 | 用途 |
| --- | --- |
| `title` / `subtitle` | 页面标题和渲染参数说明 |
| `outputDirectory` | 存放镜头文件夹的根目录 |
| `logDirectory` / `logPattern` | 渲染日志所在目录和匹配文件名的正则表达式，使用最近写入的匹配日志 |
| `shots` | 镜头编号、名称、起始帧和结束帧，含起止两帧 |
| `port` | 本机网页端口，默认 18765 |

相对路径以配置文件所在目录为基准。Windows 路径可写成 `D:/renders/project`。镜头编号使用数字，可含连字符，例如 `03-04`。模板读取四位帧号，目录示例见下方。

```text
output/
  01/
    JPG/01_0001.jpg
    EXR/01_0001.exr
  02/
    JPG/02_0121.jpg
    EXR/02_0121.exr
```

同一帧的 JPG 和 EXR 都存在且文件非空时，计为一帧。日志可选。要显示当前帧和采样，在日志中保留下面格式的任务标记和 Octane 输出。

```text
RENDER 01 1 120
[Info]Starting render frame:1
[Info]Render progress  cspp/maxspp:64/384
RESULT 01 0
```

服务只监听 `127.0.0.1`。项目配置和渲染日志留在本机。网页只读取文件和日志，渲染仍由 Cinema 4D / Octane 执行。

## 翻帧与 EXR 通道

点击镜头行打开序列，拖动帧条或用左右方向键翻看，点放大按钮查看原始分辨率。JPG 浏览只需要 Node.js。

要查看 EXR 通道，在渲染机的 Python 环境中运行 `python -m pip install OpenEXR numpy Pillow`。启动服务前可用环境变量 `EXR_PYTHON` 指定该环境的 Python 可执行文件。在帧查看器中选择 EXR 图层即可检查当前帧的实际输出通道。

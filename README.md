# 我的静态小站（GitHub Pages 版）

纯静态、零依赖、零费用。三个栏目：**作品 / 笔记 / 关于**，其中作品和笔记可以发布内容并自由排序。

---

## 一、目录说明

```
├─ index.html          网站本体（不用改）
├─ admin.html          发布助手：填表生成 JSON（不用改）
├─ .nojekyll           告诉 GitHub 不要用 Jekyll 处理，别删
├─ data/
│  ├─ modules.json     站点名字 + 有哪些栏目
│  ├─ works.json       作品的内容
│  ├─ notes.json       笔记的内容
│  └─ about.json       关于页的内容
└─ images/             放图片，JSON 里写 images/文件名.jpg
```

**你日常只需要动 `data/` 里的三个 json，其他文件都不用碰。**

---

## 二、本地看一眼效果

在站点文件夹里打开命令行，执行：

```bash
python -m http.server 8000
```

浏览器打开 <http://localhost:8000>。
（直接双击 index.html 打不开内容，因为浏览器不允许本地读取 JSON，必须走 http。）

---

## 三、第一次上线：发布到 GitHub Pages

1. 登录 GitHub，右上角 **+** → **New repository**。
2. 仓库名填 **`你的用户名.github.io`**（必须完全一致，例如 `zhangsan.github.io`），选 **Public**，点 **Create repository**。
3. 进入仓库，点 **uploading an existing file**（或 Add file → Upload files）。
4. 把这个文件夹里的**所有东西**拖进去：`index.html`、`admin.html`、`.nojekyll`、`data` 文件夹、`images` 文件夹。注意保持目录结构，`data` 要拖成文件夹而不是被摊平。
5. 下方 Commit changes 直接提交。
6. 进入仓库 **Settings** → 左侧 **Pages**。
7. Source 选 **Deploy from a branch**，Branch 选 **main**、目录选 **/(root)**，Save。
8. 等 1 分钟，刷新这个页面，顶部会出现网址：`https://你的用户名.github.io`。
9. 打开它。第一次可能要等 1–3 分钟生效。

> 注意：`.nojekyll` 是隐藏文件，Windows 资源管理器默认看不到。上传时如果拖不上去，可以在 GitHub 网页里 Add file → Create new file，文件名输入 `.nojekyll`，内容留空，提交即可。

---

## 四、日常发一条内容

**方法 A（推荐，不用写 JSON）**

1. 本地打开 `admin.html`（双击即可，不需要服务器）。
2. 点「导入现有文件」，选仓库里的 `data/works.json`。
3. 填标题、摘要、标签 → 添加到列表 → 用 ↑↓ 调顺序、★ 置顶。
4. 点「下载 JSON 文件」，得到新的 `works.json`。
5. 回 GitHub 仓库 → 进 `data` 文件夹 → Add file → Upload files → 把这个 `works.json` 拖进去覆盖 → Commit。
6. 等 30 秒 ~ 1 分钟，刷新网站就更新了。

**方法 B（直接改 JSON）**

在 GitHub 上点开 `data/works.json` → 右上角铅笔图标 → 在 `[ ]` 里加一段：

```json
{
  "id": "w-003",
  "title": "新的一条",
  "summary": "一句话说明",
  "cover": "",
  "tags": ["标签"],
  "link": "",
  "date": "2026-12-20",
  "order": 3,
  "pinned": false
}
```

注意上一段结尾要有逗号，最后一段结尾不要逗号。改完 Commit。

---

## 五、排序规则

1. `pinned: true` 的最上面（可以多条，按 order 排）
2. 然后按 `order` 数字从小到大
3. `order` 相同再按 `date` 新的在前

所以想插到第 2 位，把它的 `order` 设成 2，后面的依次加一即可；用 `admin.html` 的话它会自动重排。

---

## 六、让别人也能发布

三种，按对方的技术水平选：

| 做法 | 对方要会什么 | 你的操作 |
|---|---|---|
| **加协作者** | 会用 GitHub 网页编辑 | 仓库 Settings → Collaborators → Add people，输入对方用户名，对方接受邀请后就能直接改 `data/*.json` 并提交 |
| **让他提 PR** | 会 fork | 对方 fork 你的仓库、改完发起 Pull Request，你点 Merge |
| **只让他看** | 什么都不用会 | 把网址发给他就行 |

**不需要买域名。** 发布权跟域名无关，加个 Collaborator 就是 0 成本。

---

## 七、加一个新栏目

编辑 `data/modules.json`，在 `modules` 数组里加一行：

```json
{ "id": "gallery", "title": "相册", "type": "list", "order": 4 }
```

然后在 `data/` 里新建 `gallery.json`，内容写 `[]`。刷新网站，多出一个「相册」tab。
`type` 用 `"page"` 就是纯文字页（像「关于」那样，读 `gallery.json` 里的 `content` 字段）。

---

## 八、常见问题

**打开是 404**
- 仓库名必须是 `用户名.github.io`；
- `index.html` 必须在仓库根目录，不能套一层文件夹；
- Settings → Pages 里 Branch 要选对（main）。

**改了没生效**
- 等 1–2 分钟；
- 浏览器按 Ctrl+F5 强制刷新（有缓存）。

**页面能开但列表空白**
- 打开浏览器 F12 → Console，看是不是 `data/xxx.json` 404；
- 检查文件名大小写（GitHub 区分大小写）；
- 检查 JSON 有没有多余的逗号（可以把内容粘到 json.cn 校验）。

**图片不显示**
- 路径要写 `images/a.jpg`，不要写 `D:\图片\a.jpg`；
- 图片先传到仓库的 `images` 文件夹；
- 文件名避免中文和空格。

**想绑自己的域名**
- 仓库 Settings → Pages → Custom domain 填域名；
- 域名 DNS 加一条 CNAME 指向 `用户名.github.io`；
- 勾选 Enforce HTTPS，等证书签发（几分钟到几小时）。

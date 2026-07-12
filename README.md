# 宝宝记录

一款微信小程序，帮助家庭轻松记录宝宝的日常活动——喂奶、换尿布、睡眠、吸奶、辅食、体温、吃药、疫苗、生病，支持多家庭成员实时同步、语音快捷输入和订阅消息提醒。

## 技术栈

| 类别 | 选型 |
|------|------|
| 框架 | Taro 4.2.0 + React 18 + TypeScript |
| 样式 | Sass |
| 云开发 | 微信云开发（云函数 + 云数据库） |
| 构建 | Webpack 5 |
| 代码规范 | ESLint + Stylelint + Commitlint + Husky |
| 兼容性 | 自定义 Babel 插件降级至 iOS 9 / Android 5 |

## 功能一览

### 记录类型

| 类型 | 说明 |
|------|------|
| 喂奶 | 奶粉喂养、母乳亲喂、母乳瓶喂三种模式 |
| 换尿布 | 小便、大便、混合三种状态 |
| 睡眠 | 记录入睡与起床时间 |
| 吸奶 | 记录吸奶量 |
| 辅食 | 记录辅食种类与量 |
| 体温 | 记录体温数值 |
| 吃药 | 记录药品、剂量、服用人 |
| 疫苗 | 记录疫苗接种信息 |
| 生病 | 记录生病情况 |

### 家庭系统

- **创建家庭**：填写宝宝信息后自动创建，生成 6 位家庭号
- **邀请成员**：支持邀请链接、二维码、手动输入家庭号三种方式加入
- **实时同步**：所有家庭成员的记录通过云数据库实时同步
- **成员管理**：支持修改角色、移出成员（移出后自动轮换家庭号保障安全）
- **宝宝资料同步**：家庭内宝宝资料统一管理，避免空资料覆盖

### 语音输入

- 首页悬浮语音按钮，长按说话自动识别并填充记录
- 支持科大讯飞、百度、腾讯云三路自动降级识别
- 自然语言解析：如"喂奶 150 毫升"、"换尿布 小便"、"体温 38 度"
- 支持相对日期词：昨天、前天、明天等

### 订阅消息提醒

- 喂奶提醒：按设定间隔检查距上次喂奶时间
- 吃药提醒：按设定时间提醒服药
- 定时触发器每 5 分钟执行一次，防重复发送

### 快捷操作面板

- 底部可展开快捷面板，一键直达各记录页面
- 支持自定义已选项目、每行列数（3 列 / 4 列）
- 排序与选择状态本地存储 + 云端按用户维度同步

### 统计报表

- 按日期范围汇总各类型记录
- 今日活动卡片、昨日记录回顾
- 最近记录相对时间展示

## 项目结构

```
BabyRecord/
├── cloudfunctions/              # 云函数
│   ├── family/                  # 家庭管理（创建、邀请、加入、成员、偏好）
│   ├── records/                 # 记录读写（事务去重、分页查询、清空）
│   ├── reminders/               # 订阅消息提醒（定时触发）
│   ├── speech-to-text/          # 语音识别（讯飞/百度/腾讯云降级）
│   └── README.md                # 云开发部署说明
├── config/
│   ├── index.ts                 # Taro 构建配置
│   ├── dev.ts                   # 开发环境配置
│   └── prod.ts                  # 生产环境配置
├── scripts/
│   └── verify-core.mjs          # 核心功能校验脚本
├── src/
│   ├── assets/icons/            # PNG 图标资源
│   ├── components/
│   │   └── ui.tsx               # 通用 UI 组件（Tabs、VoiceFab 等）
│   ├── pages/
│   │   ├── index/               # 首页
│   │   ├── feed/                # 喂奶记录
│   │   ├── diaper/              # 换尿布记录
│   │   ├── sleep/               # 睡眠记录
│   │   ├── pump/                # 吸奶记录
│   │   ├── food/                # 辅食记录
│   │   ├── temperature/         # 体温记录
│   │   ├── medicine/            # 吃药记录
│   │   ├── vaccine/             # 疫苗记录
│   │   ├── illness/             # 生病记录
│   │   └── report/              # 统计报表
│   ├── utils/
│   │   ├── baby.ts              # 宝宝信息存储
│   │   ├── cloud.ts             # 云开发初始化
│   │   ├── family.ts            # 家庭系统逻辑
│   │   ├── icons.ts             # 图标统一管理
│   │   ├── qrcode.ts            # 二维码生成
│   │   ├── record-edit.ts       # 记录编辑路由
│   │   ├── records.ts           # 记录 CRUD + 云端同步
│   │   ├── reminder.ts          # 提醒设置
│   │   ├── speech.ts            # 语音录音管理
│   │   ├── speech-parser.ts     # 语音指令解析
│   │   └── voice-date-time.ts   # 语音日期时间解析
│   ├── app.config.ts            # 小程序配置
│   ├── app.ts                   # 入口逻辑
│   └── app.scss                 # 全局样式
├── package.json
├── tsconfig.json
└── project.config.json          # 微信开发者工具项目配置
```

## 快速开始

### 环境要求

- Node.js >= 18
- 微信开发者工具
- 微信云开发环境

### 安装与开发

```bash
npm install
npm run dev:weapp
```

用微信开发者工具打开项目目录，即可在模拟器中预览。

### 构建

```bash
npm run build:weapp
```

构建产物输出到 `dist/`，微信开发者工具会自动读取该目录。

### 代码检查

```bash
npm run typecheck    # TypeScript 类型检查
npm run lint         # ESLint 代码规范检查
npm run verify-core  # 核心功能校验（图标、云函数、关键逻辑）
npm test             # 类型检查 + 核心校验
```

## 云开发部署

详见 [`cloudfunctions/README.md`](./cloudfunctions/README.md)。简要步骤：

1. 在微信云开发控制台创建环境，记录环境 ID
2. 将环境 ID 填入 `src/utils/cloud.ts` 的 `cloudEnvId`
3. 创建所需数据库集合（共 8 个）
4. 依次上传部署 4 个云函数：`family` → `records` → `reminders` → `speech-to-text`
5. 为 `reminders` 配置定时触发器（每 5 分钟）
6. 按需配置语音识别服务商的环境变量

## 技术要点

### 记录去重

多家庭成员可能同时保存相同记录。`records` 云函数使用数据库事务 + `record_dedupes` 幂等键集合，确保同一时间同一内容的记录只保留一条。

### 离线容错

记录保存失败时自动进入本地待同步队列（`pendingRecordMutations`），下次读取云端记录前先重试队列，保证数据不丢失。

### 旧设备兼容

`config/index.ts` 中的 `LegacyMiniJsPlugin` 在构建完成后遍历 `dist/` 下所有 `.js` 文件，通过 Babel 降级到 iOS 9 / Android 5 兼容语法。

### 图标系统

所有图标使用 PNG 格式（非 WebP），通过 `src/utils/icons.ts` 统一管理，确保真机兼容性。图标总体积控制在 200KB 以内。

### 数据安全

所有数据库读写均通过云函数执行，云函数使用 `OPENID` 校验家庭成员身份。生产环境建议所有集合关闭客户端读写权限，仅允许云函数访问。

## Git 规范

使用 [Conventional Commits](https://www.conventionalcommits.org/) 规范：

```
feat:     新功能
fix:      修复
refactor: 重构
style:    样式
docs:     文档
chore:    杂项
```

提交时 Husky 会自动触发 Commitlint 校验。

## 许可证

私有项目，保留所有权利。

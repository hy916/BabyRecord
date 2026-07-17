# BabyRecord 微信云开发部署说明

云环境 ID：`cloud1-d9gaes161e50a04ca`

## 需要创建的集合

- `families`
- `family_members`
- `invites`
- `records`
- `record_dedupes`
- `record_activities`
- `reminder_settings`
- `reminder_logs`
- `user_preferences`

为保证家庭记录稳定分页读取，请在 `records` 集合的“索引管理”中新建复合索引：

| 字段 | 排序 |
| --- | --- |
| `familyId` | 升序 |
| `createdAt` | 降序 |

协作审计需要在 `record_activities` 集合中新建复合索引：

| 字段 | 排序 |
| --- | --- |
| `familyId` | 升序 |
| `createdAt` | 降序 |

## 需要部署的云函数

- `family`
- `records`
- `reminders`
- `speech-to-text`

在微信开发者工具里打开项目后，右键 `cloudfunctions/family`、`cloudfunctions/records`、`cloudfunctions/reminders` 和 `cloudfunctions/speech-to-text`，分别选择“上传并部署：云端安装依赖”。

## 语音识别

`speech-to-text` 会按科大讯飞、百度、腾讯云的顺序尝试识别。至少配置其中一家服务商的环境变量；未配置的服务商会被自动跳过。录音固定为 16k、16 位、单声道 WAV，上传时请选择“云端安装依赖”。

- 科大讯飞：`XFYUN_APP_ID`、`XFYUN_API_KEY`、`XFYUN_SECRET_KEY`
- 百度：`BAIDU_API_KEY`、`BAIDU_SECRET_KEY`
- 腾讯云：`TENCENT_SECRET_ID`、`TENCENT_SECRET_KEY`

可选环境变量：

- `ASR_PROVIDER_ORDER`：逗号分隔的降级顺序，例如 `tencent,xfyun,baidu`。
- `TENCENT_ENG_SERVICE_TYPE`：腾讯云识别引擎，例如已开通时可设置为 `16k_zh_medical`。
- `XFYUN_PATCH_ID`：讯飞自训练语音听写模型 ID；设置后会自动使用对应的自训练接口与 `iat_patch` 域。

请在真机测试录音。开发者工具生成的音频格式与移动端不同，客户端会直接提示改用真机。云函数日志会记录请求号、音频格式、大小、耗时和失败服务商，不记录音频内容，可据此排查配置或格式问题。

## 订阅消息提醒

1. 在微信公众平台创建一次性订阅消息模板。当前已接入两个提醒模板：

   ```text
   喂奶提醒：Xp1-dElxNG-SH_86m8Er-Jj11lrlCtZhF6wZnXtT_9E
   吃药提醒：pGLPWj7vUGHOHh4M_R0rHjQcMZPLR4xHr2CJiuiUFBM
   ```

2. 小程序构建已默认使用上面的模板 ID。如需覆盖，可写入构建环境变量：

   ```bash
   TARO_APP_RECORD_REMINDER_TEMPLATE_ID=你的喂奶模板ID \
   TARO_APP_MEDICINE_REMINDER_TEMPLATE_ID=你的吃药模板ID npm run build:weapp
   ```

3. `reminders` 云函数发送喂奶提醒时默认使用以下模板字段：

   - `time1`：上次时间
   - `thing2`：距离上次
   - `character_string3`：上次容量
   - `phrase4`：上次类型
   - `thing5`：温馨提示

   吃药提醒使用以下模板字段：

   - `thing1`：药品
   - `time2`：时间
   - `thing3`：剂量
   - `thing6`：服用人
   - `thing5`：备注

   如果你在公众平台选择的字段名不同，需要同步修改 `cloudfunctions/reminders/index.js` 里的 `data` 字段。

4. 给 `reminders` 云函数添加定时触发器，建议每 5 分钟执行一次。仅将 `config.json` 提交到仓库不会创建云端触发器，必须重新上传部署或在云开发控制台手动创建：

   ```json
   {
     "triggers": [
       {
         "name": "sendRecordReminders",
         "type": "timer",
         "config": "0 */5 * * * * *"
       }
     ]
   }
   ```

   微信开发者工具中可在云函数配置里添加触发器，也可以使用云开发控制台配置。云函数会按 `reminder_settings.times.feed` 和 `reminder_settings.times.medicine` 中用户保存的时间分别发送；语音创建的一次性提醒保存在 `oneTimeReminders`。所有提醒都会写入 `reminder_logs` 去重，避免重复发送。

5. 测试体验版或开发版提醒时，给 `reminders` 云函数配置环境变量 `MINIPROGRAM_STATE=trial` 或 `MINIPROGRAM_STATE=developer`。正式发布时可删除该变量，或设置为 `formal`。环境与当前安装的小程序版本不一致时，微信不会向该版本发送消息。

6. 微信订阅消息为一次性授权：用户在小程序里授权后，仅能发送对应模板的下一条消息。收到提醒后，需要再次打开“提醒功能”并保存开启状态来续订；这不是永久的每日推送权限。

## 数据库权限

前端保存记录、创建家庭、加入家庭都通过云函数执行，云函数会用当前用户 `OPENID` 校验家庭成员身份。

记录读取、轮询刷新和语音识别均通过云函数执行，云函数会用当前用户 `OPENID` 校验家庭成员身份。`records` 不再需要向小程序端开放读取权限；生产环境建议所有集合都保持客户端不可读写，仅允许云函数访问。

`families`、`family_members`、`invites`、`record_dedupes`、`record_activities`、`reminder_settings`、`reminder_logs`、`user_preferences` 可以保持客户端不可写，业务读写都走云函数。

## 上线前检查

- 先部署 `family`，再部署 `records`、`reminders` 和 `speech-to-text`。
- 确认云环境 ID 与 `src/utils/cloud.ts` 中的 `cloudEnvId` 一致。
- 真机打开小程序，先填写宝宝信息，确认 `families` 与 `family_members` 出现数据。
- 保存一条记录，确认 `records` 出现数据，首页和报表页能刷新。
- 确认 `records` 已创建 `(familyId: 升序, createdAt: 降序)` 复合索引，避免大量记录分页时漏读。
- 两台设备用相同时间和内容同时保存同一条记录，确认 `records` 只保留一条，`record_dedupes` 会生成对应锁记录。
- 开启提醒，确认 `reminder_settings` 出现当前用户设置。
- 调整首页快捷操作顺序，确认 `user_preferences` 出现当前用户设置。
- 在底部快捷面板展开后打开设置，可添加、移除并排序快捷项目；确认 `user_preferences.quickActionTypes` 与 `quickActionOrder` 已同步。
- 手动测试 `reminders` 云函数，可传入 `{ "now": "2026-07-11T12:00:00.000Z" }` 这类参数模拟时间。

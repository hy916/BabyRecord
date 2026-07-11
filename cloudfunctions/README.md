# BabyRecord 微信云开发部署说明

云环境 ID：`cloud1-d9gaes161e50a04ca`

## 需要创建的集合

- `families`
- `family_members`
- `invites`
- `records`
- `reminder_settings`
- `reminder_logs`
- `user_preferences`

## 需要部署的云函数

- `family`
- `records`
- `reminders`

在微信开发者工具里打开项目后，右键 `cloudfunctions/family`、`cloudfunctions/records` 和 `cloudfunctions/reminders`，分别选择“上传并部署：云端安装依赖”。

## 订阅消息提醒

1. 在微信公众平台创建一次性订阅消息模板。当前喂奶提醒模板 ID：

   ```text
   Xp1-dElxNG-SH_86m8Er-Jj11lrlCtZhF6wZnXtT_9E
   ```

2. 小程序构建已默认使用上面的模板 ID。如需覆盖，可写入构建环境变量 `TARO_APP_RECORD_REMINDER_TEMPLATE_ID`，例如：

   ```bash
   TARO_APP_RECORD_REMINDER_TEMPLATE_ID=你的模板ID npm run build:weapp
   ```

3. `reminders` 云函数发送时默认使用以下模板字段：

   - `time1`：上次时间
   - `thing2`：距离上次
   - `character_string3`：上次容量
   - `phrase4`：上次类型
   - `thing5`：温馨提示

   如果你在公众平台选择的字段名不同，需要同步修改 `cloudfunctions/reminders/index.js` 里的 `data` 字段。

4. 给 `reminders` 云函数添加定时触发器，建议每 5 分钟执行一次：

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

   微信开发者工具中可在云函数配置里添加触发器，也可以使用云开发控制台配置。云函数会按 `reminder_settings` 中用户保存的时间发送，并写入 `reminder_logs` 防止同一天同一时间重复发送。

## 数据库权限

前端保存记录、创建家庭、加入家庭都通过云函数执行，云函数会用当前用户 `OPENID` 校验家庭成员身份。

实时刷新依赖小程序端对 `records` 集合调用 `watch()`，因此 `records` 集合需要允许小程序端读取。开发阶段可将 `records` 设置为“所有用户可读，仅云函数写入”；生产环境建议改为自定义安全规则，只允许家庭成员读取对应 `familyId` 的记录。

`families`、`family_members`、`invites`、`reminder_settings`、`reminder_logs`、`user_preferences` 可以保持客户端不可写，业务读写都走云函数。

## 上线前检查

- 先部署 `family`，再部署 `records` 和 `reminders`。
- 确认云环境 ID 与 `src/utils/cloud.ts` 中的 `cloudEnvId` 一致。
- 真机打开小程序，先填写宝宝信息，确认 `families` 与 `family_members` 出现数据。
- 保存一条记录，确认 `records` 出现数据，首页和报表页能刷新。
- 开启提醒，确认 `reminder_settings` 出现当前用户设置。
- 调整首页快捷操作顺序，确认 `user_preferences` 出现当前用户设置。
- 手动测试 `reminders` 云函数，可传入 `{ "now": "2026-07-11T12:00:00.000Z" }` 这类参数模拟时间。

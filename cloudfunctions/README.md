# BabyRecord 微信云开发部署说明

云环境 ID：`cloud1-d9gaes161e50a04ca`

## 需要创建的集合

- `families`
- `family_members`
- `invites`
- `records`

## 需要部署的云函数

- `family`
- `records`

在微信开发者工具里打开项目后，右键 `cloudfunctions/family` 和 `cloudfunctions/records`，分别选择“上传并部署：云端安装依赖”。

## 数据库权限

前端保存记录、创建家庭、加入家庭都通过云函数执行，云函数会用当前用户 `OPENID` 校验家庭成员身份。

实时刷新依赖小程序端对 `records` 集合调用 `watch()`，因此 `records` 集合需要允许小程序端读取。开发阶段可将 `records` 设置为“所有用户可读，仅云函数写入”；生产环境建议改为自定义安全规则，只允许家庭成员读取对应 `familyId` 的记录。

`families`、`family_members`、`invites` 可以保持客户端不可写，业务读写都走云函数。

import { Button, Picker, ScrollView, Text, View } from '@tarojs/components'
import { generateQrMatrix } from '../../utils/qrcode'
import type { FamilyInfo } from '../../utils/family'

export interface FamilyPanelTab {
  id: number
  label: string
}

export interface FamilyPanelProps {
  family: FamilyInfo
  babyName: string
  familyCloudReady: boolean
  isFamilyOwner: boolean
  familyTab: number
  onFamilyTabChange: (id: number) => void
  showFamilyCode: boolean
  onToggleFamilyCode: (open: boolean) => void
  inviteToken: string
  joinRoleIndex: number
  onJoinRoleIndexChange: (index: number) => void
  familyPanelTabs: FamilyPanelTab[]
  familyRoles: string[]
  displayMemberName: (member: FamilyInfo['members'][number]) => string
  onCopyInvitePath: () => void
  onRefreshMembers: () => void
  onCopyFamilyCode: () => void
  onReturnToSettings: () => void
  onClose: () => void
  onLeaveFamily: () => void
  onScanJoin: () => void
  onTransferOwnership: (member: FamilyInfo['members'][number]) => void
  onRemoveMember: (member: FamilyInfo['members'][number]) => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event?: any) => void
}

export default function FamilyPanel (props: FamilyPanelProps) {
  const {
    family, babyName, familyCloudReady, isFamilyOwner, familyTab, onFamilyTabChange,
    showFamilyCode, onToggleFamilyCode, inviteToken, joinRoleIndex, onJoinRoleIndexChange,
    familyPanelTabs, familyRoles, displayMemberName, onCopyInvitePath, onRefreshMembers,
    onCopyFamilyCode, onReturnToSettings, onClose, onLeaveFamily, onScanJoin,
    onTransferOwnership, onRemoveMember, onStopTouchMove
  } = props

  return (
    <View className='editor-mask'>
      <View className='modal-backdrop' catchMove />
      <View className='family-panel' onTouchMove={onStopTouchMove}>
        <Text className='editor-title'>家庭记录</Text>

        <View className='family-tabs'>
          {familyPanelTabs.map(tab => (
            <View
              key={tab.label}
              className={`family-tab ${familyTab === tab.id ? 'family-tab--active' : ''}`}
              onClick={() => onFamilyTabChange(tab.id)}
            >
              <Text className='family-tab-text'>{tab.label}</Text>
            </View>
          ))}
        </View>

        {familyTab === 0 && (familyCloudReady || isFamilyOwner) && (
          <ScrollView className='family-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
            <View className='family-hero'>
              <View>
                <Text className='family-kicker'>当前家庭</Text>
                <Text className='family-title'>{family.babyName || babyName || '宝宝'}的记录家庭</Text>
              </View>
              <Text className='family-count'>{family.members.length}人</Text>
            </View>

            {isFamilyOwner && (
              <View className='invite-tools'>
                <Text className='invite-status'>{inviteToken ? '邀请二维码 7 天内有效' : '邀请链接生成中'}</Text>
                <View className='invite-tool-actions'>
                  <Text className='invite-tool' onClick={onCopyInvitePath}>复制邀请路径</Text>
                  <Text className='invite-tool' onClick={onRefreshMembers}>刷新成员</Text>
                </View>
              </View>
            )}

            {isFamilyOwner && (
              <View
                className={`family-code-toggle ${showFamilyCode ? 'family-code-toggle--open' : ''}`}
                onClick={() => onToggleFamilyCode(!showFamilyCode)}
              >
                <Text className='family-code-toggle-text'>家庭核对号与邀请二维码</Text>
                <Text className='family-code-toggle-arrow'>{showFamilyCode ? '收起' : '展开'}</Text>
              </View>
            )}

            {isFamilyOwner && showFamilyCode && (
              <View className='family-code-body'>
                <View className='family-code-row' onClick={onCopyFamilyCode}>
                  <View>
                    <Text className='family-code-label'>家庭核对号</Text>
                    <Text className='family-code'>{family.familyCode || family.id}</Text>
                  </View>
                  <Text className='family-code-copy'>复制</Text>
                </View>

                {inviteToken && (
                  <View className='family-qr-section'>
                    <Text className='family-qr-label'>邀请二维码</Text>
                    <View className='family-qr-box'>
                      {(() => {
                        const payload = `inviteFamilyId=${encodeURIComponent(family.id)}&inviteToken=${encodeURIComponent(inviteToken)}&babyName=${encodeURIComponent(babyName)}`
                        const matrix = generateQrMatrix(payload)
                        return (
                          <View
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              width: '300rpx',
                              height: '300rpx'
                            }}
                          >
                            {matrix.map((row, r) =>
                              row.map((cell, c) => (
                                <View
                                  key={`${r}-${c}`}
                                  style={{
                                    width: `${100 / matrix.length}%`,
                                    height: `${100 / matrix.length}%`,
                                    backgroundColor: cell === 1 ? '#000' : 'transparent'
                                  }}
                                />
                              ))
                            )}
                          </View>
                        )
                      })()}
                    </View>
                    <Text className='family-qr-save-hint'>家人扫码后选择身份即可加入；二维码 7 天有效</Text>
                  </View>
                )}
              </View>
            )}

            <View className='member-list'>
              <Text className='member-list-title'>家庭成员</Text>
              {family.members.map(member => {
                const displayName = displayMemberName(member)
                return (
                  <View className='member-row' key={member.id}>
                    <Text className='member-avatar'>{displayName.slice(0, 1)}</Text>
                    <View className='member-main'>
                      <Text className='member-name'>{displayName}</Text>
                      <Text className='member-role'>{member.role}</Text>
                    </View>
                    {member.isOwner ? (
                      <Text className='member-status'>创建者</Text>
                    ) : isFamilyOwner ? (
                      <View className='member-actions'>
                        <Text className='member-transfer' onClick={() => onTransferOwnership(member)}>转让</Text>
                        <Text className='member-remove' onClick={() => onRemoveMember(member)}>移出</Text>
                      </View>
                    ) : (
                      <Text className='member-status'>已加入</Text>
                    )}
                  </View>
                )
              })}
            </View>

            <Text className='family-tip'>{isFamilyOwner ? '邀请二维码仅限一位家人使用，7 天内有效。记录会同步到微信云开发，并在家人设备上刷新。' : '你已加入当前家庭。退出后，本机的家庭资料、记录、照护计划和提醒会一并清除。'}</Text>
          </ScrollView>
        )}

        {familyTab === 1 && (
          <ScrollView className='family-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
            <View className='family-scan-section'>
              <Text className='family-scan-desc'>扫描对方分享的家庭二维码，即可加入对方的记录家庭。</Text>
              <View className='invite-box join-role-box'>
                <Text className='invite-title'>我的身份</Text>
                <Picker
                  mode='selector'
                  range={familyRoles}
                  value={joinRoleIndex}
                  onChange={(event: any) => onJoinRoleIndexChange(Number(event.detail.value))}
                >
                  <View className='invite-role'>
                    <Text>{familyRoles[joinRoleIndex]}</Text>
                    <Text className='editor-chevron'>›</Text>
                  </View>
                </Picker>
              </View>
            </View>
          </ScrollView>
        )}

        <View className='editor-actions editor-actions--three'>
          <View className='editor-btn editor-btn--ghost' onClick={onReturnToSettings}>返回设置</View>
          <View className='editor-btn editor-btn--ghost' onClick={onClose}>关闭</View>
          {familyTab === 0 && isFamilyOwner ? (
            <Button className='editor-btn editor-btn--share' openType='share'>邀请</Button>
          ) : familyTab === 0 ? (
            <View className='editor-btn editor-btn--danger' onClick={onLeaveFamily}>退出家庭</View>
          ) : (
            <View className='editor-btn' onClick={onScanJoin}>扫一扫</View>
          )}
        </View>
      </View>
    </View>
  )
}

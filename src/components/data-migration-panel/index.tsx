import { ScrollView, Text, View } from '@tarojs/components'

interface DataMigrationPanelProps {
  recordCount: number
  babyName: string
  onExportBackup: () => void
  onExportDoctorSummary: () => void
  onImportFromFile: () => void
  onImportFromClipboard: () => void
  onBackToSettings: () => void
  onClose: () => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event?: any) => void
}

/**
 * 首页「数据迁移面板」展示组件（导出备份 / 医生摘要 / 导入）。
 * 导出与导入的副作用 handler 由 Index 持有（它们会写入 baby / family / records / 快捷配置等共享状态），
 * 本组件只负责渲染并回调，可见性由 Index 的 showDataPanel 控制（外层 {showDataPanel && ...}）。
 */
export default function DataMigrationPanel ({
  recordCount,
  babyName,
  onExportBackup,
  onExportDoctorSummary,
  onImportFromFile,
  onImportFromClipboard,
  onBackToSettings,
  onClose,
  onStopTouchMove
}: DataMigrationPanelProps) {
  return (
    <View className='editor-mask'>
      <View className='modal-backdrop' catchMove />
      <View className='data-panel' onTouchMove={onStopTouchMove}>
        <Text className='editor-title'>数据迁移</Text>
        <ScrollView className='data-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
          <View className='data-hero'>
            <View>
              <Text className='data-kicker'>当前本地数据</Text>
              <Text className='data-title'>{recordCount}条记录</Text>
            </View>
            <Text className='data-badge'>{babyName}</Text>
          </View>
          <Text className='data-tip'>导出备份可在其他账号导入；医生摘要会生成便于阅读和分享的 PDF。</Text>
          <View className='data-actions'>
            <View className='data-action data-action--primary' onClick={onExportBackup}>
              <Text className='data-action-title'>导出完整备份</Text>
              <Text className='data-action-desc'>JSON 文件，可重新导入</Text>
            </View>
            <View className='data-action data-action--green' onClick={onExportDoctorSummary}>
              <Text className='data-action-title'>导出医生摘要</Text>
              <Text className='data-action-desc'>PDF 摘要，按时间列出记录</Text>
            </View>
            <View className='data-action' onClick={onImportFromFile}>
              <Text className='data-action-title'>选择文件导入</Text>
              <Text className='data-action-desc'>选择之前导出的 JSON 备份</Text>
            </View>
            <View className='data-action' onClick={onImportFromClipboard}>
              <Text className='data-action-title'>从剪贴板导入</Text>
              <Text className='data-action-desc'>粘贴完整备份内容</Text>
            </View>
          </View>
        </ScrollView>
        <View className='editor-actions'>
          <View className='editor-btn editor-btn--ghost' onClick={onBackToSettings}>返回设置</View>
          <View className='editor-btn' onClick={onClose}>关闭</View>
        </View>
      </View>
    </View>
  )
}

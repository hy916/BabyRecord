import { Image, Text, View } from '@tarojs/components'
import { appIcons } from '../../utils/icons'

interface FamilyBabySwitcherProps {
  /** 宝宝展示名（来自 baby.name || '宝宝信息未填写'） */
  displayName: string
  /** 月龄/天龄文案（来自 calcAge(baby.birthday, baby.birthTime)） */
  ageText: string
  statusBarHeight: number
  navBarHeight: number
  onOpenBabyEditor: () => void
}

/**
 * 首页顶部「家庭 / 宝宝切换」展示组件。
 * 仅渲染宝宝头像、昵称、月龄，点击触发 onOpenBabyEditor（由 Index 持有，打开编辑/设置弹层）。
 * 自身无状态，便于首页退化为编排层。
 */
export default function FamilyBabySwitcher ({
  displayName,
  ageText,
  statusBarHeight,
  navBarHeight,
  onOpenBabyEditor
}: FamilyBabySwitcherProps) {
  return (
    <View className='home-top' style={{ paddingTop: `${statusBarHeight}px` }}>
      <View className='home-top-inner' style={{ height: `${navBarHeight}px` }}>
        <View className='baby' onClick={onOpenBabyEditor}>
          <Image className='baby-avatar' src={appIcons.baby} mode='aspectFit' />
          <View>
            <Text className='baby-name'>{displayName}</Text>
            <Text className='baby-age'>{ageText}</Text>
          </View>
        </View>
      </View>
    </View>
  )
}

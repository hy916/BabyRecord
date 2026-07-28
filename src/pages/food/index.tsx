import { useState } from 'react'
import { Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell, SelectRow } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import './index.scss'

const foods = [
  ['🌾', '谷物'],
  ['🥩', '肉类'],
  ['🐟', '水产'],
  ['🥕', '蔬菜'],
  ['🍎', '水果'],
  ['🥘', '汤'],
  ['🍴', '其他']
]

const reactions = [
  ['😍', '很喜欢'],
  ['😊', '喜欢'],
  ['😐', '一般'],
  ['☹️', '不喜欢'],
  ['😭', '拒绝']
]

const amountOptions = ['5', '10', '15', '20', '30', '50', '80', '100']
const unitOptions = ['克 (g)', '勺', '毫升 (mL)', '份']

export default function FoodPage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'food')
  const detailParts = (editingRecord?.detail || '').split(' · ')
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const initialFoodType = String(editingRecord?.meta?.foodType || detailParts[0] || voiceParams.foodType || '谷物')
  const initialReaction = String(editingRecord?.meta?.reaction || reactions.find(([, label]) => editingRecord?.detail.includes(label))?.[1] || voiceParams.reaction || '')
  const initialAmount = String(editingRecord?.meta?.amount || detailParts[1]?.match(/\d+(?:\.\d+)?/)?.[0] || voiceParams.amount || '5')
  const initialUnit = String(editingRecord?.meta?.unit || unitOptions.find(item => detailParts[1]?.includes(item)) || voiceParams.unit || '克 (g)')
  const foodAmountOptions = amountOptions.includes(initialAmount)
    ? amountOptions
    : [...amountOptions, initialAmount].sort((a, b) => Number(a) - Number(b))
  const [foodType, setFoodType] = useState(initialFoodType)
  const [reaction, setReaction] = useState(initialReaction)
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : voiceDateTime)
  const [amount, setAmount] = useState(initialAmount)
  const [unit, setUnit] = useState(initialUnit)
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const isEditing = Boolean(editingRecord)
  useVoicePageDiagnostics('food', voiceParams, {
    date: time.date,
    time: time.time,
    foodType,
    amount,
    unit,
    reaction
  })
  const save = async () => {
    const nextRecord = {
      type: 'food' as const,
      icon: '🥣',
      title: '辅食',
      detail: [foodType, `${amount}${unit}`, reaction].filter(Boolean).join(' · '),
      date: time.date,
      time: time.time,
      meta: { foodType, amount: Number.parseFloat(amount) || 0, unit, reaction: reaction || undefined },
      note
    }
    const saved = editingRecord
      ? await updateRecord(editingRecord.id, nextRecord)
      : await saveRecord(nextRecord)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    if (editingRecord) {
      Taro.showToast({ title: '已更新', icon: 'success' })
    } else {
      Taro.showToast({ title: '已保存', icon: 'success' })
    }
    backAfterMutation(saved?.id)
  }

  return (
    <PageShell
      title={isEditing ? '编辑辅食' : '记录辅食'}
      onSave={save}
      saveText={isEditing ? '保存修改' : '保存记录'}
      onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}
    >
      <Card>
        <DateTimeRow label='喂食时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <View className='food-card'>
          <Text className='section-title food-title'>辅食类型</Text>
          <View className='choice-grid'>
            {foods.map(([icon, label]) => (
              <View
                className={`icon-choice ${foodType === label ? 'icon-choice--active' : ''}`}
                key={label}
                onClick={() => setFoodType(label)}
              >
                <Text className='choice-icon'>{icon}</Text>
                <Text>{label}</Text>
              </View>
            ))}
          </View>
        </View>
        <SelectRow label='食量' options={foodAmountOptions} initial={Math.max(0, foodAmountOptions.indexOf(initialAmount))} onChange={setAmount} />
        <SelectRow label='单位' options={unitOptions} initial={Math.max(0, unitOptions.indexOf(initialUnit))} onChange={setUnit} last />
      </Card>

      <Card className='reaction-card'>
        <Text className='section-title food-title'>宝宝反应（可选）</Text>
        <View className='reaction-grid'>
          {reactions.map(([icon, label]) => (
            <View
              className={`icon-choice ${reaction === label ? 'icon-choice--active' : ''}`}
              key={label}
              onClick={() => setReaction(label)}
            >
              <Text className='choice-icon'>{icon}</Text>
              <Text>{label}</Text>
            </View>
          ))}
        </View>
      </Card>

      <NoteCard placeholder='记录宝宝的辅食情况，如是否过敏、喜好程度、食用方式等' initialValue={note} onChange={setNote} />
    </PageShell>
  )
}

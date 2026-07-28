import { useState } from 'react'
import { Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell, Segment } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import './index.scss'

const peeColors = [
  ['#f8f8de', '乳白色'],
  ['#f8a8ba', '粉色'],
  ['#fffdda', '正常'],
  ['#ffd20b', '黄色'],
  ['#ff6268', '红色'],
  ['#d4863d', '浓茶色']
]

const stoolTags = ['膏状', '泡沫样', '有奶瓣', '有食物残渣', '蛋花样', '水样便', '羊屎便', '含血便']

const stoolColors = [
  ['#2d2d2d', '黑色'],
  ['#2f5c34', '墨绿色'],
  ['#ffd20b', '黄色'],
  ['#9b4e12', '棕色'],
  ['#ff6268', '红色'],
  ['#d1d1d1', '灰白色']
]

export default function DiaperPage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'diaper')
  const detail = editingRecord?.detail || ''
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceStatus = voiceParams.status as string | undefined
  const voiceDateTime: DateTimeValue = editingRecord
    ? { date: editingRecord.date, time: editingRecord.time }
    : dateTimeFromVoiceParams(voiceParams)
  const initialStatus = editingRecord
    ? String(editingRecord.meta?.diaperStatus || (detail.includes('小便+大便') ? 'both' : detail.includes('大便') ? 'stool' : 'pee'))
    : (voiceStatus || 'both')
  const initialPeeColor = String(editingRecord?.meta?.peeColor || detail.match(/尿色([^ ·]+)/)?.[1] || voiceParams.peeColor || '正常')
  const initialStoolTag = String(editingRecord?.meta?.stoolTag || stoolTags.find(tag => detail.includes(tag)) || '膏状')
  const initialStoolColor = String(editingRecord?.meta?.stoolColor || stoolColors.find(([, color]) => detail.includes(color))?.[1] || '黄色')
  const [status, setStatus] = useState(initialStatus)
  const [peeColor, setPeeColor] = useState(initialPeeColor)
  const [stoolTag, setStoolTag] = useState(initialStoolTag)
  const [stoolColor, setStoolColor] = useState(initialStoolColor)
  const [time, setTime] = useState<DateTimeValue>(voiceDateTime)
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  useVoicePageDiagnostics('diaper', voiceParams, {
    date: time.date,
    time: time.time,
    status,
    peeColor,
    stoolTag,
    stoolColor
  })
  const showPee = status === 'pee' || status === 'both'
  const showStool = status === 'stool' || status === 'both'
  const statusLabel = status === 'pee' ? '小便' : status === 'stool' ? '大便' : '小便+大便'
  const isEditing = Boolean(editingRecord)
  const save = async () => {
    const diaperDetail = [
      statusLabel,
      showPee ? `尿色${peeColor}` : '',
      showStool ? `${stoolTag} · ${stoolColor}` : ''
    ].filter(Boolean).join(' · ')
    const nextRecord = {
      type: 'diaper' as const,
      icon: '🩲',
      title: '换尿布',
      detail: diaperDetail,
      date: time.date,
      time: time.time,
      meta: { diaperStatus: status, peeColor, stoolTag, stoolColor },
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
      title={isEditing ? '编辑换尿布' : '记录换尿布'}
      onSave={save}
      saveText={isEditing ? '保存修改' : '保存记录'}
      onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}
    >
      <Card className='diaper-top'>
        <DateTimeRow label='换尿布时间' initialDate={time.date} initialTime={time.time} onChange={setTime} last />
        <Text className='section-title diaper-status-title'>尿布状态</Text>
        <Segment
          active={status}
          onChange={setStatus}
          items={[
            { key: 'pee', label: '小便' },
            { key: 'stool', label: '大便' },
            { key: 'both', label: '小便+大便' }
          ]}
        />
      </Card>

      {showPee && (
        <Card className='section-card'>
          <Text className='section-title'>小便颜色</Text>
          <View className='color-row'>
            {peeColors.map(([color, label]) => (
              <View
                className={`color-item ${peeColor === label ? 'color-item--active' : ''}`}
                key={label}
                onClick={() => setPeeColor(label)}
              >
                <View className='color-dot' style={{ background: color }} />
                <Text>{label}</Text>
              </View>
            ))}
          </View>
        </Card>
      )}

      {showStool && (
        <Card className='section-card'>
          <Text className='section-title'>大便性状</Text>
          <View className='tag-wrap'>
            {stoolTags.map(tag => (
              <View
                className={`tag-chip ${stoolTag === tag ? 'tag-chip--active' : ''}`}
                key={tag}
                onClick={() => setStoolTag(tag)}
              >
                {tag}
              </View>
            ))}
          </View>
        </Card>
      )}

      {showStool && (
        <Card className='section-card'>
          <Text className='section-title'>大便颜色</Text>
          <View className='color-row'>
            {stoolColors.map(([color, label]) => (
              <View
                className={`color-item ${stoolColor === label ? 'color-item--active' : ''}`}
                key={label}
                onClick={() => setStoolColor(label)}
              >
                <View className='color-dot' style={{ background: color }} />
                <Text>{label}</Text>
              </View>
            ))}
          </View>
        </Card>
      )}

      <View className='diaper-note'>
        <NoteCard placeholder='记录宝宝的尿布情况，比如是否有红屁屁、尿量多少等' initialValue={note} onChange={setNote} />
      </View>
    </PageShell>
  )
}

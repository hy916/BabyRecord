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

const temperatures = ['35.8°C', '36.0°C', '36.2°C', '36.5°C', '36.8°C', '37.0°C', '37.2°C', '37.5°C', '38.0°C', '38.5°C', '39.0°C', '39.5°C']
const parts = ['腋下', '额头', '耳温', '口腔', '肛温']

function getTempStatus (value: string) {
  const temp = Number.parseFloat(value)
  if (temp >= 39.1) return { label: '高热', className: 'fever-badge fever-badge--high' }
  if (temp >= 38.1) return { label: '中热', className: 'fever-badge fever-badge--middle' }
  if (temp >= 37.5) return { label: '低热', className: 'fever-badge fever-badge--low' }
  return { label: '正常', className: 'green-badge' }
}

export default function TemperaturePage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'temperature')
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const initialTemperature = editingRecord?.meta?.temperature
    ? `${editingRecord.meta.temperature}°C`
    : editingRecord?.detail.match(/\d+(?:\.\d+)?°C/)?.[0] || (voiceParams.temperature ? `${voiceParams.temperature}°C` : '36.5°C')
  const initialPart = String(editingRecord?.meta?.part || parts.find(item => editingRecord?.detail.includes(item)) || voiceParams.part || '腋下')
  const temperatureOptions = temperatures.includes(initialTemperature)
    ? temperatures
    : [...temperatures, initialTemperature].sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b))
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : voiceDateTime)
  const [part, setPart] = useState(initialPart)
  const [temperature, setTemperature] = useState(initialTemperature)
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const isEditing = Boolean(editingRecord)
  useVoicePageDiagnostics('temperature', voiceParams, {
    date: time.date,
    time: time.time,
    temperature,
    part
  })
  const status = getTempStatus(temperature)
  const save = async () => {
    const nextRecord = {
      type: 'temperature' as const,
      icon: '🌡️',
      title: '体温',
      detail: `${temperature} · ${part} · ${status.label}`,
      date: time.date,
      time: time.time,
      meta: { temperature: Number.parseFloat(temperature) || 0, part, status: status.label },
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
      title={isEditing ? '编辑体温' : '记录体温'}
      onSave={save}
      saveText={isEditing ? '保存修改' : '保存记录'}
      onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}
    >
      <Card>
        <DateTimeRow label='测量时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <SelectRow label='测量部位' options={parts} initial={Math.max(0, parts.indexOf(initialPart))} onChange={setPart} />
        <SelectRow
          label='体温值'
          options={temperatureOptions}
          initial={Math.max(0, temperatureOptions.indexOf(initialTemperature))}
          last
          onChange={setTemperature}
          status={<View className={status.className}>{status.label}</View>}
        />
        <View className='temperature-reference'>
          <Text className='reference-title'>体温参考表</Text>
          <View className='reference-row'><Text>正常体温</Text><Text>36.0°C - 37.4°C</Text></View>
          <View className='reference-row'><Text>低热</Text><Text>37.5°C - 38.0°C</Text></View>
          <View className='reference-row'><Text>中热</Text><Text>38.1°C - 39.0°C</Text></View>
          <View className='reference-row'><Text>高热</Text><Text>≥ 39.1°C</Text></View>
        </View>
      </Card>

      <NoteCard placeholder='记录测量部位、宝宝状态等，如腋温测量、是否发烧等' initialValue={note} onChange={setNote} />
    </PageShell>
  )
}

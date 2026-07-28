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

const symptoms = ['发热', '咳嗽', '流鼻涕', '腹泻', '呕吐', '皮疹', '其他']
const severities = ['轻微', '一般', '明显']
const temperatures = ['未测量', '37.5°C', '38.0°C', '38.5°C', '39.0°C', '39.5°C']

export default function IllnessPage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'illness')
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : voiceDateTime)
  const [symptom, setSymptom] = useState(String(editingRecord?.meta?.symptom || voiceParams.symptom || '发热'))
  const [severity, setSeverity] = useState(String(editingRecord?.meta?.severity || voiceParams.severity || '轻微'))
  const initialTemperature = editingRecord?.meta?.temperature ? `${editingRecord.meta.temperature}°C` : voiceParams.temperature ? `${voiceParams.temperature}°C` : '未测量'
  const temperatureOptions = temperatures.includes(initialTemperature)
    ? temperatures
    : [...temperatures, initialTemperature].sort((a, b) => {
        if (a === '未测量') return -1
        if (b === '未测量') return 1
        return Number.parseFloat(a) - Number.parseFloat(b)
      })
  const [temperature, setTemperature] = useState(initialTemperature)
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const isEditing = Boolean(editingRecord)
  useVoicePageDiagnostics('illness', voiceParams, {
    date: time.date,
    time: time.time,
    symptom,
    severity,
    temperature
  })

  const save = async () => {
    const nextRecord = {
      type: 'illness' as const,
      icon: '🤒',
      title: '生病',
      detail: `${symptom} · ${severity}${temperature === '未测量' ? '' : ` · ${temperature}`}`,
      date: time.date,
      time: time.time,
      meta: { symptom, severity, temperature: Number.parseFloat(temperature) || 0 },
      note
    }
    const saved = editingRecord ? await updateRecord(editingRecord.id, nextRecord) : await saveRecord(nextRecord)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    Taro.showToast({ title: isEditing ? '已更新' : '已保存', icon: 'success' })
    backAfterMutation(saved?.id)
  }

  return (
    <PageShell title={isEditing ? '编辑生病' : '记录生病'} onSave={save} saveText={isEditing ? '保存修改' : '保存记录'} onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}>
      <Card className='illness-card'>
        <DateTimeRow label='开始时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <Text className='section-title illness-title'>主要症状</Text>
        <View className='illness-grid'>
          {symptoms.map(item => <View key={item} className={`illness-choice ${symptom === item ? 'illness-choice--active' : ''}`} onClick={() => setSymptom(item)}>{item}</View>)}
        </View>
        <Text className='section-title illness-title'>症状程度</Text>
        <View className='illness-grid'>
          {severities.map(item => <View key={item} className={`illness-choice ${severity === item ? 'illness-choice--active' : ''}`} onClick={() => setSeverity(item)}>{item}</View>)}
        </View>
        <SelectRow label='体温' options={temperatureOptions} initial={Math.max(0, temperatureOptions.indexOf(temperature))} onChange={setTemperature} last />
      </Card>
      <NoteCard placeholder='记录持续时间、用药情况、就医结果和宝宝精神状态等' initialValue={note} onChange={setNote} />
    </PageShell>
  )
}

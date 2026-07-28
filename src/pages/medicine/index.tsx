import { useEffect, useMemo, useState } from 'react'
import { Input, Picker, ScrollView, Switch, Text, View } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell, SelectRow } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, fetchRecordsFromCloud, getRecords, saveRecord, todayValue, updateRecord, watchFamilyRecords } from '../../utils/records'
import { fetchCareDataFromCloud, getCareData, getMedicinePlans, medicinePlanDailyTarget, medicinePlanOverallProgress, medicinePlanProgress, saveMedicinePlans, type MedicinePlan } from '../../utils/care'
import { getCachedFamily } from '../../utils/family'
import { useAppShare } from '../../utils/app-share'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import './index.scss'

const units = ['mL', 'mg', 'mcg', 'IU', '单位', '片', '包', '滴', '粒', '丸', '喷', '其他']
const routes = ['口服', '外用', '雾化', '其他']
const frequencyModes = ['每日', '按间隔', '按需']
const frequencyModeKeys: Array<NonNullable<MedicinePlan['frequencyMode']>> = ['daily', 'interval', 'as-needed']
const dailyFrequencyOptions = ['每日 1 次', '每日 2 次', '每日 3 次', '每日 4 次']
const defaultScheduleTimes = ['08:00', '14:00', '20:00', '22:00']
type PlanChoice = 'single' | string
type PlanDraft = {
  id: string
  name: string
  dosage: string
  unit: string
  frequencyMode: NonNullable<MedicinePlan['frequencyMode']>
  dailyFrequency: number
  intervalHours: number
  scheduleTimes: string[]
  startDate: string
  endDate: string
  route: string
  note: string
  createdAt: number
}

function splitDose (value: string, explicitUnit = '') {
  if (explicitUnit) return { dosage: value, unit: explicitUnit }
  const matched = value.match(/^(\d+(?:\.\d+)?)\s*(.*)$/)
  return { dosage: matched?.[1] || '', unit: matched?.[2] || 'mL' }
}

function scheduleTimesFor (count: number, saved: string[] = []) {
  return Array.from({ length: count }, (_, index) => saved[index] || defaultScheduleTimes[index] || '08:00')
}

function planDraftFrom (plan?: MedicinePlan, seed: Partial<PlanDraft> = {}): PlanDraft {
  const dose = splitDose(plan?.dosage || seed.dosage || '', plan?.unit || seed.unit || '')
  const mode = plan?.frequencyMode || 'interval'
  const dailyFrequency = Math.max(1, Math.min(4, Number(plan?.dailyFrequency) || (mode === 'daily' ? 1 : medicinePlanDailyTarget(plan || { intervalHours: 24 } as MedicinePlan))))
  return {
    id: plan?.id || '',
    name: plan?.name || seed.name || '',
    dosage: dose.dosage,
    unit: units.includes(dose.unit) ? dose.unit : '其他',
    frequencyMode: mode,
    dailyFrequency,
    intervalHours: Math.max(1, Number(plan?.intervalHours) || 24),
    scheduleTimes: scheduleTimesFor(dailyFrequency, plan?.scheduleTimes),
    startDate: plan?.startDate || seed.startDate || todayValue(),
    endDate: plan?.endDate || '',
    route: plan?.route || seed.route || '口服',
    note: plan?.note || '',
    createdAt: plan?.createdAt || Date.now()
  }
}

function planDoseLabel (plan: MedicinePlan) {
  const dose = splitDose(plan.dosage, plan.unit)
  return dose.dosage ? `${dose.dosage}${dose.unit}` : '未填剂量'
}

function planFrequencyLabel (plan: MedicinePlan) {
  if (plan.frequencyMode === 'as-needed') return '按需使用'
  if (plan.frequencyMode === 'daily') return `每日 ${medicinePlanDailyTarget(plan)} 次`
  return `每 ${plan.intervalHours} 小时一次`
}

export default function MedicinePage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'medicine')
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const [plans, setPlans] = useState(getMedicinePlans)
  const [planRecords, setPlanRecords] = useState(getRecords)
  const initialPlan = plans.find(plan => plan.id === String(editingRecord?.meta?.planId || '')) || (plans.length === 1 && !editingRecord ? plans[0] : undefined)
  const initialDose = splitDose(initialPlan?.dosage || '', initialPlan?.unit)
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : voiceDateTime)
  const [planChoice, setPlanChoice] = useState<PlanChoice>(editingRecord?.meta?.planId ? String(editingRecord.meta.planId) : initialPlan?.id || '')
  const [name, setName] = useState(String(editingRecord?.meta?.name || voiceParams.name || initialPlan?.name || ''))
  const [dosage, setDosage] = useState(String(editingRecord?.meta?.dosage || voiceParams.dosage || initialDose.dosage))
  const [unit, setUnit] = useState(String(editingRecord?.meta?.unit || voiceParams.unit || initialDose.unit))
  const [route, setRoute] = useState(String(editingRecord?.meta?.route || voiceParams.route || initialPlan?.route || '口服'))
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const [showPlanManager, setShowPlanManager] = useState(false)
  const [planEditor, setPlanEditor] = useState<PlanDraft | null>(null)
  const isEditing = Boolean(editingRecord)
  useVoicePageDiagnostics('medicine', voiceParams, {
    date: time.date,
    time: time.time,
    name,
    dosage,
    unit,
    route
  })
  const family = getCachedFamily()
  const familyId = family?.cloudReady ? family.id : ''
  // Medication plans are shared care data: any active family member can maintain them.
  const canManagePlans = Boolean(family?.cloudReady && family.members.some(member => member.isSelf))
  const selectedPlan = plans.find(plan => plan.id === planChoice)
  const progress = useMemo(() => selectedPlan ? medicinePlanProgress(selectedPlan, time.date, planRecords) : null, [selectedPlan, time.date, planRecords])
  const overallProgress = useMemo(() => selectedPlan ? medicinePlanOverallProgress(selectedPlan, planRecords) : null, [selectedPlan, planRecords])

  const applyPlan = (plan: MedicinePlan) => {
    const dose = splitDose(plan.dosage, plan.unit)
    setPlanChoice(plan.id)
    setName(plan.name)
    setDosage(dose.dosage)
    setUnit(units.includes(dose.unit) ? dose.unit : '其他')
    setRoute(plan.route || '口服')
  }

  useDidShow(() => {
    setPlanRecords(getRecords())
    if (familyId) void fetchRecordsFromCloud(familyId).then(setPlanRecords)
    void fetchCareDataFromCloud().then(data => {
      if (!data) return
      const cloudPlans = data.medicinePlans.filter(plan => plan.enabled)
      setPlans(cloudPlans)
      if (!isEditing && !planChoice && cloudPlans.length === 1) applyPlan(cloudPlans[0])
    })
  })

  useEffect(() => {
    if (!familyId) return undefined
    const watcher = watchFamilyRecords(familyId, setPlanRecords)
    return () => { void watcher?.close() }
  }, [familyId])

  const choosePlan = async () => {
    const actions = canManagePlans
      ? ['新建用药计划', '管理用药计划', '单次用药（无需计划）']
      : ['单次用药（无需计划）']
    const labels = [...plans.map(plan => plan.name), ...actions]
    try {
      const result = await Taro.showActionSheet({ itemList: labels })
      if (result.tapIndex < plans.length) applyPlan(plans[result.tapIndex])
      else if (actions[result.tapIndex - plans.length] === '新建用药计划') setPlanEditor(planDraftFrom(undefined, { name, dosage, unit, route, startDate: time.date }))
      else if (actions[result.tapIndex - plans.length] === '管理用药计划') setShowPlanManager(true)
      else setPlanChoice('single')
    } catch {}
  }

  const savePlanEditor = async () => {
    if (!canManagePlans) {
      Taro.showToast({ title: '请先创建或加入家庭后再管理用药计划', icon: 'none' })
      return
    }
    if (!planEditor?.name.trim()) {
      Taro.showToast({ title: '请填写药品名称', icon: 'none' })
      return
    }
    const existing = plans.find(plan => plan.id === planEditor.id)
    const dailyFrequency = Math.max(1, Math.min(4, Number(planEditor.dailyFrequency) || 1))
    const plan: MedicinePlan = {
      id: existing?.id || `plan-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
      name: planEditor.name.trim(),
      dosage: planEditor.dosage.trim(),
      unit: planEditor.unit,
      frequencyMode: planEditor.frequencyMode,
      dailyFrequency,
      intervalHours: Math.max(1, Number(planEditor.intervalHours) || 24),
      scheduleTimes: planEditor.frequencyMode === 'daily'
        ? scheduleTimesFor(dailyFrequency, planEditor.scheduleTimes)
        : planEditor.frequencyMode === 'interval'
          ? [planEditor.scheduleTimes[0] || '08:00']
          : [],
      startDate: planEditor.startDate || todayValue(),
      endDate: planEditor.endDate.trim(),
      route: planEditor.route,
      note: planEditor.note.trim(),
      enabled: true,
      createdAt: existing?.createdAt || planEditor.createdAt || Date.now()
    }
    const nextPlans = existing
      ? getCareData().medicinePlans.map(item => item.id === plan.id ? plan : item)
      : [plan, ...getCareData().medicinePlans]
    const result = await saveMedicinePlans(nextPlans)
    if (result.conflict) {
      setPlans(result.data.medicinePlans.filter(item => item.enabled))
      Taro.showToast({ title: '计划已被其他成员修改，已刷新', icon: 'none' })
      return
    }
    if (!result.ok) {
      Taro.showToast({ title: '计划保存失败，请稍后重试', icon: 'none' })
      return
    }
    setPlans(result.data.medicinePlans.filter(item => item.enabled))
    setPlanEditor(null)
    setShowPlanManager(false)
    applyPlan(plan)
    Taro.showToast({ title: existing ? '计划已更新' : '计划已创建', icon: 'success' })
  }

  const deletePlanEditor = async () => {
    if (!planEditor?.id) return
    if (!canManagePlans) {
      Taro.showToast({ title: '请先创建或加入家庭后再管理用药计划', icon: 'none' })
      return
    }
    const confirmed = await Taro.showModal({ title: '删除用药计划', content: `确定删除“${planEditor.name}”吗？历史吃药记录不会删除。`, confirmText: '删除', confirmColor: '#e75b68' })
    if (!confirmed.confirm) return
    const nextPlans = getCareData().medicinePlans.filter(plan => plan.id !== planEditor.id)
    const result = await saveMedicinePlans(nextPlans)
    if (result.conflict) {
      setPlans(result.data.medicinePlans.filter(item => item.enabled))
      Taro.showToast({ title: '计划已被其他成员修改，已刷新', icon: 'none' })
      return
    }
    if (!result.ok) {
      Taro.showToast({ title: '计划删除失败，请稍后重试', icon: 'none' })
      return
    }
    setPlans(result.data.medicinePlans.filter(item => item.enabled))
    const nextEnabledPlans = nextPlans.filter(plan => plan.enabled)
    if (planChoice === planEditor.id) setPlanChoice(nextEnabledPlans.length === 1 ? nextEnabledPlans[0].id : '')
    setPlanEditor(null)
    Taro.showToast({ title: '计划已删除', icon: 'success' })
  }

  const save = async () => {
    if (!name.trim()) {
      Taro.showToast({ title: '请填写药品名称', icon: 'none' })
      return
    }
    if (!isEditing && !planChoice) {
      Taro.showToast({ title: '请选择用药计划或单次用药', icon: 'none' })
      return
    }
    const plan = selectedPlan
    const target = plan ? medicinePlanDailyTarget(plan) : 0
    const done = plan ? medicinePlanProgress(plan, time.date).taken + (isEditing ? 0 : 1) : 0
    const progressText = plan && target > 0 ? ` · 今日${Math.min(done, target)}/${target}` : plan ? ` · ${planFrequencyLabel(plan)}` : ''
    const nextRecord = {
      type: 'medicine' as const,
      icon: '💊',
      title: '吃药',
      detail: `${name.trim()} · ${dosage || '未填剂量'}${dosage ? unit : ''} · ${route}${progressText}`,
      date: time.date,
      time: time.time,
      meta: { name: name.trim(), dosage: Number.parseFloat(dosage) || 0, unit, route, planId: plan?.id || '', planName: plan?.name || '', targetDaily: target, planFrequency: plan?.frequencyMode || '' },
      note
    }
    const saved = editingRecord ? await updateRecord(editingRecord.id, nextRecord) : await saveRecord(nextRecord)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    Taro.showToast({ title: isEditing ? '已更新' : plan && target > 0 ? `已记录，今日 ${Math.min(done, target)}/${target}` : '已保存', icon: 'success' })
    backAfterMutation(saved?.id)
  }

  const planLabel = selectedPlan ? selectedPlan.name : planChoice === 'single' ? '单次用药（无需计划）' : '请选择用药计划'

  return (
    <PageShell title={isEditing ? '编辑吃药' : '记录吃药'} onSave={save} saveText={isEditing ? '保存修改' : '保存记录'} onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}>
      <Card className='medicine-card'>
        <DateTimeRow label='用药时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <View className='medicine-input-row medicine-plan-row' onClick={() => void choosePlan()}><Text className='field-label'>用药计划</Text><View><Text className={`medicine-plan-choice ${!planChoice ? 'medicine-plan-choice--empty' : ''}`}>{planLabel}</Text><Text className='editor-chevron'>›</Text></View></View>
        {progress && selectedPlan ? <View className='medicine-progress'><Text>{progress.target > 0 ? '今日计划' : planFrequencyLabel(selectedPlan)}</Text><Text>{progress.target > 0 ? `${progress.taken}/${progress.target} 次 · ${progress.percentage}%` : `已记录 ${progress.taken} 次`}</Text></View> : null}
        {overallProgress ? <View className='medicine-progress medicine-progress--total'><Text>总进度</Text><Text>{overallProgress.hasTotal ? `${overallProgress.recorded}/${overallProgress.total} 次 · ${overallProgress.percentage}%` : `累计已记录 ${overallProgress.recorded} 次`}</Text></View> : null}
        <View className='medicine-input-row'><Text className='field-label'>药品名称</Text><Input className='medicine-input' value={name} placeholder='如：维生素 D3' placeholderClass='note-placeholder' onInput={event => setName(event.detail.value)} /></View>
        <View className='medicine-input-row'><Text className='field-label'>单次剂量</Text><Input className='medicine-input medicine-input--small' type='digit' value={dosage} placeholder='选填' placeholderClass='note-placeholder' onInput={event => setDosage(event.detail.value)} /></View>
        <SelectRow label='剂量单位' options={units} initial={Math.max(0, units.indexOf(unit))} onChange={setUnit} />
        <SelectRow label='用药方式' options={routes} initial={Math.max(0, routes.indexOf(route))} onChange={setRoute} />
      </Card>
      <NoteCard placeholder='记录医嘱、用药原因和宝宝反应等' initialValue={note} onChange={setNote} />

      {showPlanManager && <View className='medicine-modal-mask'><View className='medicine-modal-backdrop' catchMove /><View className='medicine-plan-manager'><Text className='medicine-modal-title'>管理用药计划</Text><ScrollView className='medicine-plan-manager-scroll' scrollY enableFlex showScrollbar={false}>{plans.length ? plans.map(plan => { const total = medicinePlanOverallProgress(plan, planRecords); return <View className='medicine-plan-list-row' key={plan.id} onClick={() => setPlanEditor(planDraftFrom(plan))}><View><Text className='medicine-plan-list-title'>{plan.name}</Text><Text className='medicine-plan-list-meta'>{planDoseLabel(plan)} · {planFrequencyLabel(plan)}</Text><Text className='medicine-plan-list-meta'>{total.hasTotal ? `总进度 ${total.recorded}/${total.total} 次 · ${total.percentage}%` : `累计已记录 ${total.recorded} 次`}</Text></View><Text className='editor-chevron'>›</Text></View> }) : <Text className='medicine-plan-empty'>还没有用药计划。</Text>}</ScrollView><View className='medicine-modal-actions'><View className='medicine-modal-btn medicine-modal-btn--ghost' onClick={() => setShowPlanManager(false)}>关闭</View><View className='medicine-modal-btn' onClick={() => setPlanEditor(planDraftFrom())}>新建</View></View></View></View>}
      {planEditor && (
        <View className='medicine-modal-mask'>
          <View className='medicine-modal-backdrop' catchMove />
          <View className='medicine-plan-editor'>
            <Text className='medicine-modal-title'>{planEditor.id ? '编辑用药计划' : '新建用药计划'}</Text>
            <ScrollView className='medicine-plan-editor-scroll' scrollY enableFlex showScrollbar={false}>
              <Input className='medicine-plan-editor-input' value={planEditor.name} placeholder='药品名称，如：维生素AD' onInput={event => setPlanEditor({ ...planEditor, name: event.detail.value })} />
              <View className='medicine-plan-editor-dose'>
                <Input className='medicine-plan-editor-input medicine-plan-editor-input--dose' type='digit' value={planEditor.dosage} placeholder='单次剂量' onInput={event => setPlanEditor({ ...planEditor, dosage: event.detail.value })} />
                <Picker mode='selector' range={units} value={Math.max(0, units.indexOf(planEditor.unit))} onChange={event => setPlanEditor({ ...planEditor, unit: units[Number(event.detail.value)] })}>
                  <View className='medicine-plan-picker'>{planEditor.unit}<Text className='editor-chevron'>›</Text></View>
                </Picker>
              </View>
              <View className='medicine-plan-field'>
                <Text>服用频率</Text>
                <Picker mode='selector' range={frequencyModes} value={Math.max(0, frequencyModeKeys.indexOf(planEditor.frequencyMode))} onChange={event => {
                  const mode = frequencyModeKeys[Number(event.detail.value)] || 'daily'
                  setPlanEditor({ ...planEditor, frequencyMode: mode, scheduleTimes: mode === 'daily' ? scheduleTimesFor(planEditor.dailyFrequency, planEditor.scheduleTimes) : [planEditor.scheduleTimes[0] || '08:00'] })
                }}
                >
                  <View className='medicine-plan-picker'>{frequencyModes[Math.max(0, frequencyModeKeys.indexOf(planEditor.frequencyMode))]}<Text className='editor-chevron'>›</Text></View>
                </Picker>
              </View>
              {planEditor.frequencyMode === 'daily' ? <>
                <View className='medicine-plan-field'>
                  <Text>每日次数</Text>
                  <Picker mode='selector' range={dailyFrequencyOptions} value={Math.max(0, planEditor.dailyFrequency - 1)} onChange={event => {
                    const dailyFrequency = Number(event.detail.value) + 1
                    setPlanEditor({ ...planEditor, dailyFrequency, scheduleTimes: scheduleTimesFor(dailyFrequency, planEditor.scheduleTimes) })
                  }}
                  >
                    <View className='medicine-plan-picker'>{dailyFrequencyOptions[planEditor.dailyFrequency - 1]}<Text className='editor-chevron'>›</Text></View>
                  </Picker>
                </View>
                {scheduleTimesFor(planEditor.dailyFrequency, planEditor.scheduleTimes).map((value, index) => <View className='medicine-plan-field' key={`${index}-${value}`}><Text>第 {index + 1} 次时间</Text><Picker mode='time' value={value} onChange={event => { const scheduleTimes = scheduleTimesFor(planEditor.dailyFrequency, planEditor.scheduleTimes); scheduleTimes[index] = String(event.detail.value); setPlanEditor({ ...planEditor, scheduleTimes }) }}><View className='medicine-plan-picker'>{value}<Text className='editor-chevron'>›</Text></View></Picker></View>)}
              </> : null}
              {planEditor.frequencyMode === 'interval' ? <><View className='medicine-plan-field'><Text>间隔时长</Text><View className='medicine-plan-inline-input'><Input type='number' value={String(planEditor.intervalHours)} onInput={event => setPlanEditor({ ...planEditor, intervalHours: Number(event.detail.value) || 1 })} /><Text>小时</Text></View></View><View className='medicine-plan-field'><Text>首次提醒时间</Text><Picker mode='time' value={planEditor.scheduleTimes[0] || '08:00'} onChange={event => setPlanEditor({ ...planEditor, scheduleTimes: [String(event.detail.value)] })}><View className='medicine-plan-picker'>{planEditor.scheduleTimes[0] || '08:00'}<Text className='editor-chevron'>›</Text></View></Picker></View></> : null}
              {planEditor.frequencyMode === 'as-needed' ? <Text className='medicine-plan-help'>按需计划不计算每日或总完成率，仅累计记录次数。</Text> : null}
              <View className='medicine-plan-field'><Text>开始日期</Text><Picker mode='date' value={planEditor.startDate} onChange={event => setPlanEditor({ ...planEditor, startDate: String(event.detail.value) })}><View className='medicine-plan-picker'>{planEditor.startDate}<Text className='editor-chevron'>›</Text></View></Picker></View>
              <View className='medicine-plan-field'><Text>长期服用</Text><Switch checked={!planEditor.endDate} color='#f75b9c' onChange={event => setPlanEditor({ ...planEditor, endDate: event.detail.value ? '' : planEditor.startDate })} /></View>
              {planEditor.endDate ? <View className='medicine-plan-field'><Text>结束日期</Text><Picker mode='date' value={planEditor.endDate} start={planEditor.startDate} onChange={event => setPlanEditor({ ...planEditor, endDate: String(event.detail.value) })}><View className='medicine-plan-picker'>{planEditor.endDate}<Text className='editor-chevron'>›</Text></View></Picker></View> : null}
              <View className='medicine-plan-field'><Text>用药方式</Text><Picker mode='selector' range={routes} value={Math.max(0, routes.indexOf(planEditor.route))} onChange={event => setPlanEditor({ ...planEditor, route: routes[Number(event.detail.value)] })}><View className='medicine-plan-picker'>{planEditor.route}<Text className='editor-chevron'>›</Text></View></Picker></View>
              <Input className='medicine-plan-editor-input' value={planEditor.note} placeholder='医嘱备注（选填，如饭后）' onInput={event => setPlanEditor({ ...planEditor, note: event.detail.value })} />
            </ScrollView>
            <View className='medicine-modal-actions'>{planEditor.id ? <View className='medicine-modal-btn medicine-modal-btn--danger' onClick={() => void deletePlanEditor()}>删除</View> : null}<View className='medicine-modal-btn medicine-modal-btn--ghost' onClick={() => setPlanEditor(null)}>取消</View><View className='medicine-modal-btn' onClick={() => void savePlanEditor()}>保存</View></View>
          </View>
        </View>
      )}
    </PageShell>
  )
}

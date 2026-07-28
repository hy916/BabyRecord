import { useEffect, useMemo, useState } from 'react'
import { Image, ScrollView, Text, View } from '@tarojs/components'
import { useDidShow } from '@tarojs/taro'
import { getCachedFamily } from '../../utils/family'
import { iconForRecordType, recordIconVisualScale } from '../../utils/icons'
import { BabyRecord, RecordType, fetchRecordsFromCloud, formatDateLabel, getRecords, pad, todayValue, watchFamilyRecords } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import './index.scss'

type FeedMetric = 'feedCount' | 'feedAmount' | 'breastTime'
type SleepMetric = 'sleepDuration' | 'sleepCount'
type FeedFilter = 'all' | 'breast' | 'bottle' | 'formula'
type DiaperFilter = 'all' | 'pee' | 'stool' | 'both' | 'dry'
type ReportRange = 7 | 30

type ChartPoint = { key: string; label: string; value: number }

const allCategories: Array<{ key: RecordType, label: string }> = [
  { key: 'feed', label: '喂奶' },
  { key: 'sleep', label: '睡眠' },
  { key: 'diaper', label: '换尿布' },
  { key: 'pump', label: '吸奶' },
  { key: 'food', label: '辅食' },
  { key: 'temperature', label: '体温' },
  { key: 'medicine', label: '吃药' },
  { key: 'vaccine', label: '疫苗' },
  { key: 'illness', label: '生病' },
  { key: 'growth', label: '成长' }
]
const feedMetrics: Array<{ key: FeedMetric, label: string }> = [
  { key: 'feedCount', label: '次数' },
  { key: 'feedAmount', label: '奶量' },
  { key: 'breastTime', label: '亲喂时长' }
]
const sleepMetrics: Array<{ key: SleepMetric, label: string }> = [
  { key: 'sleepDuration', label: '总时长' },
  { key: 'sleepCount', label: '次数' }
]
const feedFilters: Array<{ key: FeedFilter, label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'breast', label: '母乳亲喂' },
  { key: 'bottle', label: '母乳瓶喂' },
  { key: 'formula', label: '奶粉喂养' }
]
const diaperFilters: Array<{ key: DiaperFilter, label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'pee', label: '小便' },
  { key: 'stool', label: '大便' },
  { key: 'both', label: '小便+大便' },
  { key: 'dry', label: '干爽' }
]
const reportRanges: Array<{ key: ReportRange, label: string }> = [{ key: 7, label: '近 7 天' }, { key: 30, label: '近 30 天' }]

function parseLocalDate (date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function dateKey (date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function recentDays (range: ReportRange) {
  const today = parseLocalDate(todayValue())
  return Array.from({ length: range }, (_, index) => {
    const date = new Date(today)
    date.setDate(today.getDate() - (range - 1 - index))
    return {
      key: dateKey(date),
      label: index === range - 1 ? '今天' : index === range - 2 ? '昨天' : range === 30 && index % 5 !== 0 ? '' : `${date.getMonth() + 1}.${date.getDate()}`
    }
  })
}

function previousDays (range: ReportRange) {
  const today = parseLocalDate(todayValue())
  return Array.from({ length: range }, (_, index) => {
    const date = new Date(today)
    date.setDate(today.getDate() - range * 2 + 1 + index)
    return dateKey(date)
  })
}

function sumMl (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const metaAmount = Number(record.meta?.amountMl || record.meta?.totalMl || 0)
    if (metaAmount > 0) return total + metaAmount
    return total + Array.from(record.detail.matchAll(/(\d+(?:\.\d+)?)\s*mL/gi)).reduce((sum, match) => sum + Number(match[1]), 0)
  }, 0)
}

function sumFoodGram (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const amount = Number(record.meta?.amount || 0)
    return String(record.meta?.unit || '').includes('克') ? total + amount : total
  }, 0)
}

function breastSeconds (record: BabyRecord) {
  const total = Number(record.meta?.totalSeconds || 0)
  if (total > 0) return total
  const left = Number(record.meta?.leftSeconds || 0)
  const right = Number(record.meta?.rightSeconds || 0)
  if (left + right > 0) return left + right
  const leftMatch = record.detail.match(/左(\d{2}):(\d{2})/)
  const rightMatch = record.detail.match(/右(\d{2}):(\d{2})/)
  const minutes = (match: RegExpMatchArray | null) => match ? Number(match[1]) * 60 + Number(match[2]) : 0
  const clockSeconds = minutes(leftMatch) + minutes(rightMatch)
  if (clockSeconds > 0) return clockSeconds
  const readableSeconds = (side: '左' | '右') => {
    const match = record.detail.match(new RegExp(`${side}(\\d+)(?:分钟|分)(?:(\\d+)秒?)?`))
    return match ? Number(match[1]) * 60 + Number(match[2] || 0) : 0
  }
  return readableSeconds('左') + readableSeconds('右')
}

function sleepMinutes (record: BabyRecord) {
  const startTime = String(record.meta?.sleepStartTime || '')
  const endTime = String(record.meta?.sleepEndTime || '')
  const match = record.detail.match(/(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/)
  const [startHour, startMinute] = (startTime || (match ? `${match[1]}:${match[2]}` : '')).split(':').map(Number)
  const [endHour, endMinute] = (endTime || (match ? `${match[3]}:${match[4]}` : '')).split(':').map(Number)
  if (!Number.isFinite(startHour) || !Number.isFinite(startMinute) || !Number.isFinite(endHour) || !Number.isFinite(endMinute)) return 0
  const start = startHour * 60 + startMinute
  let end = endHour * 60 + endMinute
  if (end < start) end += 24 * 60
  return Math.max(0, end - start)
}

function formatMinutes (minutes: number) {
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}小时${minutes % 60}分钟` : `${minutes}分钟`
}

function matchFeedFilter (record: BabyRecord, filter: FeedFilter) {
  if (filter === 'all') return true
  return record.meta?.feedKind === filter || record.title.includes(filter === 'breast' ? '母乳亲喂' : filter === 'bottle' ? '母乳瓶喂' : '奶粉喂养')
}

function matchDiaperFilter (record: BabyRecord, filter: DiaperFilter) {
  if (filter === 'all') return true
  const status = String(record.meta?.diaperStatus || '')
  if (status) return status === filter
  const mixed = record.detail.includes('小便+大便')
  if (filter === 'both') return mixed
  if (filter === 'pee') return record.detail.includes('小便') && !mixed
  if (filter === 'stool') return record.detail.includes('大便') && !mixed
  return record.detail.includes('干爽')
}

function chartValue (records: BabyRecord[], category: RecordType, feedMetric: FeedMetric, sleepMetric: SleepMetric) {
  if (category === 'feed' && feedMetric === 'feedAmount') return sumMl(records)
  if (category === 'feed' && feedMetric === 'breastTime') return Math.round(records.reduce((sum, record) => sum + breastSeconds(record), 0) / 60)
  if (category === 'sleep' && sleepMetric === 'sleepDuration') return records.reduce((sum, record) => sum + sleepMinutes(record), 0)
  if (category === 'pump') return sumMl(records)
  if (category === 'food') return sumFoodGram(records)
  if (category === 'temperature') return records.reduce((max, record) => Math.max(max, Number(record.meta?.temperature || 0)), 0)
  return records.length
}

function chartUnit (category: RecordType, feedMetric: FeedMetric, sleepMetric: SleepMetric) {
  if (category === 'feed' && feedMetric === 'feedAmount') return 'mL'
  if (category === 'feed' && feedMetric === 'breastTime') return '分钟'
  if (category === 'sleep' && sleepMetric === 'sleepDuration') return '分钟'
  if (category === 'pump') return 'mL'
  if (category === 'food') return 'g'
  if (category === 'temperature') return '°C'
  return '次'
}

function formatMetricValue (value: number, unit: string) {
  if (!value) return '--'
  if (unit === '分钟') return formatMinutes(Math.round(value))
  if (unit === '°C') return `${value.toFixed(1)}°C`
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`
}

function dayDisplay (point: ChartPoint) {
  if (point.label === '今天' || point.label === '昨天') return point.label
  const [, m, d] = point.key.split('-')
  return `${Number(m)}月${Number(d)}日`
}

export default function ReportPage () {
  useAppShare({
    title: '宝宝成长报告 · 记录每一天的小进步',
    path: '/pages/report/index'
  })
  const [records, setRecords] = useState<BabyRecord[]>([])
  const [category, setCategory] = useState<RecordType>('feed')
  const [feedMetric, setFeedMetric] = useState<FeedMetric>('feedCount')
  const [sleepMetric, setSleepMetric] = useState<SleepMetric>('sleepDuration')
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all')
  const [diaperFilter, setDiaperFilter] = useState<DiaperFilter>('all')
  const [reportRange, setReportRange] = useState<ReportRange>(7)
  const [selectedBar, setSelectedBar] = useState<string | null>(null)
  const family = getCachedFamily()
  const familyId = family?.cloudReady ? family.id : ''

  useDidShow(() => {
    setRecords(getRecords())
  })
  useEffect(() => {
    if (!familyId) return undefined
    void fetchRecordsFromCloud(familyId).then(setRecords)
    const watcher = watchFamilyRecords(familyId, setRecords)
    return () => { void watcher?.close() }
  }, [familyId])

  useEffect(() => { setSelectedBar(null) }, [category, feedMetric, sleepMetric, feedFilter, diaperFilter, reportRange])

  const activeRecords = useMemo(() => records.filter(record => {
    if (record.type !== category) return false
    if (category === 'feed') return matchFeedFilter(record, feedFilter)
    if (category === 'diaper') return matchDiaperFilter(record, diaperFilter)
    return true
  }), [records, category, feedFilter, diaperFilter])
  const days = recentDays(reportRange)
  const unit = chartUnit(category, feedMetric, sleepMetric)
  const points: ChartPoint[] = days.map(day => {
    const dayRecords = activeRecords.filter(record => record.date === day.key)
    return { ...day, value: chartValue(dayRecords, category, feedMetric, sleepMetric) }
  })
  const periodRecords = activeRecords.filter(record => days.some(day => day.key === record.date))
  const recentRecords = periodRecords.slice(0, 20)
  const previousPeriodKeys = previousDays(reportRange)
  const previousPeriodRecords = activeRecords.filter(record => previousPeriodKeys.includes(record.date))
  const maxValue = Math.max(1, ...points.map(point => point.value))
  const total = periodRecords.length
  const currentValue = chartValue(periodRecords, category, feedMetric, sleepMetric)
  const previousValue = chartValue(previousPeriodRecords, category, feedMetric, sleepMetric)
  const dailyAverage = currentValue / reportRange
  const valueChange = currentValue - previousValue
  const activePoints = points.filter(point => point.value > 0)
  const highestPoint = activePoints.reduce<ChartPoint | undefined>((highest, point) => !highest || point.value > highest.value ? point : highest, undefined)
  const lowestPoint = activePoints.reduce<ChartPoint | undefined>((lowest, point) => !lowest || point.value < lowest.value ? point : lowest, undefined)
  const temperatures = periodRecords.map(record => Number(record.meta?.temperature || 0)).filter(value => value > 0)
  const temperatureHigh = temperatures.length ? Math.max(...temperatures) : 0
  const temperatureLow = temperatures.length ? Math.min(...temperatures) : 0
  const activeCategory = allCategories.find(item => item.key === category)?.label || ''
  const latestTemperature = records
    .filter(record => record.type === 'temperature')
    .map(record => Number(record.meta?.temperature || 0))
    .find(value => value > 0) || 0
  const careAlerts = [
    ...(latestTemperature >= 38 ? [`最新体温记录为 ${latestTemperature.toFixed(1)}°C，建议复测并按医生建议处理。`] : []),
    ...(previousValue > 0 && currentValue > 0 && currentValue <= previousValue * 0.6 ? [`${activeCategory}较上一周期明显减少，建议结合宝宝实际状态留意记录。`] : [])
  ]
  const hasData = points.some(point => point.value > 0)
  const selectedPoint = selectedBar ? points.find(p => p.key === selectedBar) : null
  const selectedDayRecords = selectedPoint ? activeRecords.filter(r => r.date === selectedPoint.key) : []
  const chartTitle = category === 'temperature' ? `${activeCategory}趋势（每日最高）` : `${activeCategory}趋势`

  const changeCategory = (next: RecordType) => {
    setCategory(next)
    setFeedFilter('all')
    setDiaperFilter('all')
  }

  return (
    <View className='report-page'>
      <ScrollView className='report-category-scroll' scrollX enableFlex showScrollbar={false}>
        <View className='report-category-list'>
          {allCategories.map(item => <View key={item.key} className={`report-category ${category === item.key ? 'report-category--active' : ''}`} onClick={() => changeCategory(item.key)}>{item.label}</View>)}
        </View>
      </ScrollView>

      <View className='report-content'>
        <View className='report-overview'>
          <View>
            <Text className='report-eyebrow'>{reportRanges.find(item => item.key === reportRange)?.label} · {activeCategory}</Text>
            <Text className='report-total'>{formatMetricValue(currentValue, unit)}</Text>
            <Text className='report-caption'>共 {total} 条记录</Text>
          </View>
          <View className='range-switch'>
            {reportRanges.map(item => <View key={item.key} className={`range-switch-item ${reportRange === item.key ? 'range-switch-item--active' : ''}`} onClick={() => setReportRange(item.key)}>{item.label}</View>)}
          </View>
        </View>

        {category === 'feed' && <View className='metric-tabs'>{feedMetrics.map(item => <View key={item.key} className={`metric-tab ${feedMetric === item.key ? 'metric-tab--active' : ''}`} onClick={() => setFeedMetric(item.key)}>{item.label}</View>)}</View>}
        {category === 'sleep' && <View className='metric-tabs metric-tabs--two'>{sleepMetrics.map(item => <View key={item.key} className={`metric-tab ${sleepMetric === item.key ? 'metric-tab--active' : ''}`} onClick={() => setSleepMetric(item.key)}>{item.label}</View>)}</View>}
        {(category === 'feed' || category === 'diaper') && <ScrollView scrollX className='filter-scroll' enableFlex showScrollbar={false}><View className='filter-list'>{(category === 'feed' ? feedFilters : diaperFilters).map(item => <View key={item.key} className={`filter-chip ${(category === 'feed' ? feedFilter : diaperFilter) === item.key ? 'filter-chip--active' : ''}`} onClick={() => category === 'feed' ? setFeedFilter(item.key as FeedFilter) : setDiaperFilter(item.key as DiaperFilter)}>{item.label}</View>)}</View></ScrollView>}

        <View className='report-insights'>
          <View className='report-insight'><Text className='report-insight-label'>日均</Text><Text className='report-insight-value'>{formatMetricValue(dailyAverage, unit)}</Text></View>
          <View className='report-insight'><Text className='report-insight-label'>较上期</Text><Text className={`report-insight-value ${valueChange > 0 ? 'report-insight-value--up' : valueChange < 0 ? 'report-insight-value--down' : ''}`}>{valueChange === 0 ? '持平' : `${valueChange > 0 ? '+' : ''}${formatMetricValue(valueChange, unit)}`}</Text></View>
          <View className='report-insight'><Text className='report-insight-label'>{category === 'temperature' ? '最高 / 最低' : '单日最高 / 最低'}</Text><Text className='report-insight-value'>{category === 'temperature' ? `${formatMetricValue(temperatureHigh, unit)} / ${formatMetricValue(temperatureLow, unit)}` : highestPoint && lowestPoint ? `${formatMetricValue(highestPoint.value, unit)} / ${formatMetricValue(lowestPoint.value, unit)}` : '--'}</Text></View>
        </View>

        {careAlerts.length ? <View className='report-alerts'>{careAlerts.map(alert => <Text className='report-alert' key={alert}>{alert}</Text>)}</View> : null}

        <View className='chart-card'>
          <View className='chart-header'><Text>{chartTitle}</Text><Text>{unit}</Text></View>
          <View className='chart-plot'>
            {!hasData && <View className='chart-empty'>暂无统计数据</View>}
            <View className='chart-bars' style={{ gridTemplateColumns: `repeat(${points.length}, 1fr)` }}>
              {points.map(point => (
                <View
                  className={`bar-slot ${selectedBar === point.key ? 'bar-slot--active' : ''}`}
                  key={point.key}
                  onClick={() => setSelectedBar(selectedBar === point.key ? null : point.key)}
                >
                  {selectedBar === point.key && point.value > 0 && <Text className='bar-value-label'>{point.value}</Text>}
                  <View className='bar' style={{ height: `${Math.max(point.value ? 10 : 0, (point.value / maxValue) * 100)}%` }} />
                </View>
              ))}
            </View>
          </View>
          <View className={`chart-axis ${reportRange === 30 ? 'chart-axis--dense' : ''}`} style={{ gridTemplateColumns: `repeat(${points.length}, 1fr)` }}>{points.map(point => <Text key={point.key}>{point.label}</Text>)}</View>
          {selectedPoint && (
            <View className='chart-tooltip'>
              <View className='chart-tooltip-info'>
                <Text className='chart-tooltip-date'>{dayDisplay(selectedPoint)}</Text>
                <Text className='chart-tooltip-count'>{selectedDayRecords.length} 条记录</Text>
              </View>
              <Text className='chart-tooltip-value'>{selectedPoint.value} {unit}</Text>
            </View>
          )}
        </View>

        <Text className='recent-title'>最近记录</Text>
        {recentRecords.length > 0 ? recentRecords.map(record => <View className='record-card' key={record.id}>
          <Image className='record-icon' style={{ transform: `scale(${recordIconVisualScale[record.type]})` }} src={iconForRecordType(record.type)} mode='aspectFit' />
          <View className='record-main'><Text className='record-title'>{record.title}</Text><Text className='record-detail'>{record.detail}</Text></View>
          <View className='record-meta'><Text>{formatDateLabel(record.date)}</Text><Text>{record.time}</Text></View>
        </View>) : <View className='empty-report'><Text className='empty-title'>暂无{activeCategory}记录</Text><Text className='empty-desc'>保存记录后会自动汇总到这里</Text></View>}
        {periodRecords.length > recentRecords.length ? <Text className='recent-hint'>仅展示最近 20 条，共 {periodRecords.length} 条记录</Text> : null}
      </View>
    </View>
  )
}

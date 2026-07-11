import { useEffect, useState } from 'react'
import { Image, ScrollView, Text, View } from '@tarojs/components'
import { useDidShow } from '@tarojs/taro'
import { getCachedFamily } from '../../utils/family'
import { iconForRecordType } from '../../utils/icons'
import { BabyRecord, fetchRecordsFromCloud, formatDateLabel, getRecords, pad, todayValue, watchFamilyRecords } from '../../utils/records'
import './index.scss'

type Category = 'feed' | 'sleep' | 'diaper'
type FeedMetric = 'feedCount' | 'feedAmount' | 'breastTime'
type SleepMetric = 'sleepDuration' | 'sleepCount'
type FeedFilter = 'all' | 'breast' | 'bottle' | 'formula'
type DiaperFilter = 'all' | 'pee' | 'stool' | 'both' | 'dry'
type ReportRange = 7 | 30

type ChartPoint = {
  key: string
  label: string
  value: number
}

const topTabs: Array<{ key: Category, label: string }> = [
  { key: 'feed', label: '喂奶' },
  { key: 'sleep', label: '睡眠' },
  { key: 'diaper', label: '换尿不湿' }
]

const feedMetrics: Array<{ key: FeedMetric, label: string }> = [
  { key: 'feedCount', label: '喂奶次数' },
  { key: 'feedAmount', label: '喂奶量' },
  { key: 'breastTime', label: '亲喂时间' }
]

const sleepMetrics: Array<{ key: SleepMetric, label: string }> = [
  { key: 'sleepDuration', label: '睡眠时间' },
  { key: 'sleepCount', label: '睡眠次数' }
]

const feedFilters: Array<{ key: FeedFilter, label: string, color: string }> = [
  { key: 'all', label: '全部', color: '#a9a9a9' },
  { key: 'breast', label: '母乳亲喂', color: '#f52355' },
  { key: 'bottle', label: '母乳瓶喂', color: '#ffe933' },
  { key: 'formula', label: '奶粉喂养', color: '#2e9be8' }
]

const diaperFilters: Array<{ key: DiaperFilter, label: string, color: string }> = [
  { key: 'all', label: '全部', color: '#a9a9a9' },
  { key: 'pee', label: '小便', color: '#f52355' },
  { key: 'stool', label: '大便', color: '#ffe933' },
  { key: 'both', label: '小便+大便', color: '#2e9be8' },
  { key: 'dry', label: '干爽', color: '#49ad54' }
]

const reportRanges: Array<{ key: ReportRange, label: string }> = [
  { key: 7, label: '近7天' },
  { key: 30, label: '近30天' }
]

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
    const key = dateKey(date)
    const label = index === range - 1
      ? '今天'
      : index === range - 2
        ? '昨天'
        : range === 30 && index % 5 !== 0
          ? ''
          : `${date.getMonth() + 1}.${date.getDate()}`
    return { key, label }
  })
}

function sumMl (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const metaMl = Number(record.meta?.amountMl || record.meta?.totalMl || 0)
    if (metaMl > 0) return total + metaMl
    const matches = record.detail.matchAll(/(\d+(?:\.\d+)?)\s*mL/gi)
    return total + Array.from(matches).reduce((sum, match) => sum + Number(match[1]), 0)
  }, 0)
}

function breastSeconds (record: BabyRecord) {
  const leftMeta = Number(record.meta?.leftSeconds || 0)
  const rightMeta = Number(record.meta?.rightSeconds || 0)
  if (leftMeta + rightMeta > 0) return leftMeta + rightMeta
  const left = record.detail.match(/左(\d{2}):(\d{2})/)
  const right = record.detail.match(/右(\d{2}):(\d{2})/)
  const leftSeconds = left ? Number(left[1]) * 60 + Number(left[2]) : 0
  const rightSeconds = right ? Number(right[1]) * 60 + Number(right[2]) : 0
  return leftSeconds + rightSeconds
}

function formatMinutes (minutes: number) {
  const hours = Math.floor(minutes / 60)
  const remain = minutes % 60
  return hours > 0 ? `${hours}小时${remain}分钟` : `${remain}分钟`
}

function sleepMinutes (record: BabyRecord) {
  const startTime = String(record.meta?.sleepStartTime || '')
  const endTime = String(record.meta?.sleepEndTime || '')
  if (startTime && endTime) {
    const [startHour, startMinute] = startTime.split(':').map(Number)
    const [endHour, endMinute] = endTime.split(':').map(Number)
    const start = startHour * 60 + startMinute
    let end = endHour * 60 + endMinute
    if (end < start) end += 24 * 60
    return Math.max(0, end - start)
  }
  const match = record.detail.match(/(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/)
  if (!match) return 0
  const start = Number(match[1]) * 60 + Number(match[2])
  let end = Number(match[3]) * 60 + Number(match[4])
  if (end < start) end += 24 * 60
  return Math.max(0, end - start)
}

function matchFeedFilter (record: BabyRecord, filter: FeedFilter) {
  if (filter === 'all') return true
  if (record.meta?.feedKind) return record.meta.feedKind === filter
  if (filter === 'breast') return record.title.includes('母乳亲喂')
  if (filter === 'bottle') return record.title.includes('母乳瓶喂')
  return record.title.includes('奶粉喂养')
}

function matchDiaperFilter (record: BabyRecord, filter: DiaperFilter) {
  if (filter === 'all') return true
  if (record.meta?.diaperStatus) {
    if (filter === 'both') return record.meta.diaperStatus === 'both'
    if (filter === 'pee') return record.meta.diaperStatus === 'pee'
    if (filter === 'stool') return record.meta.diaperStatus === 'stool'
    return record.meta.diaperStatus === 'dry'
  }
  const mixed = record.detail.includes('小便+大便')
  if (filter === 'both') return mixed
  if (filter === 'pee') return record.detail.includes('小便') && !mixed
  if (filter === 'stool') return record.detail.includes('大便') && !mixed
  return record.detail.includes('干爽')
}

function yAxisMax (values: number[], unit: string) {
  const max = Math.max(0, ...values)
  if (unit === '次') return max <= 3 ? 3 : Math.ceil(max / 6) * 6
  const step = unit === 'mL' ? 50 : 50
  return Math.max(250, Math.ceil(max / step) * step)
}

function axisLabels (max: number, unit: string) {
  if (unit === '次') {
    const step = max / 6
    return Array.from({ length: 7 }, (_, index) => {
      const value = max - step * index
      return Number.isInteger(value) ? String(value) : value.toFixed(1)
    })
  }
  const step = max / 5
  return Array.from({ length: 6 }, (_, index) => String(Math.round(max - step * index)))
}

export default function ReportPage () {
  const [records, setRecords] = useState<BabyRecord[]>([])
  const [category, setCategory] = useState<Category>('feed')
  const [feedMetric, setFeedMetric] = useState<FeedMetric>('feedCount')
  const [sleepMetric, setSleepMetric] = useState<SleepMetric>('sleepDuration')
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all')
  const [diaperFilter, setDiaperFilter] = useState<DiaperFilter>('all')
  const [reportRange, setReportRange] = useState<ReportRange>(7)
  const cachedFamily = getCachedFamily()
  const familyId = cachedFamily?.cloudReady ? cachedFamily.id : ''

  useDidShow(() => {
    setRecords(getRecords())
  })

  useEffect(() => {
    if (!familyId) return undefined

    void fetchRecordsFromCloud(familyId).then(setRecords)
    const watcher = watchFamilyRecords(familyId, setRecords)
    return () => {
      void watcher?.close()
    }
  }, [familyId])

  const feedRecords = records.filter(record => record.type === 'feed' && matchFeedFilter(record, feedFilter))
  const sleepRecords = records.filter(record => record.type === 'sleep')
  const diaperRecords = records.filter(record => record.type === 'diaper' && matchDiaperFilter(record, diaperFilter))
  const activeRecords = category === 'feed' ? feedRecords : category === 'sleep' ? sleepRecords : diaperRecords
  const days = recentDays(reportRange)
  const chartUnit = category === 'feed'
    ? feedMetric === 'feedCount' ? '次' : feedMetric === 'feedAmount' ? 'mL' : '分钟'
    : category === 'sleep'
      ? sleepMetric === 'sleepCount' ? '次' : '分钟'
      : '次'

  const points: ChartPoint[] = days.map(day => {
    const dayRecords = activeRecords.filter(record => record.date === day.key)
    let value = dayRecords.length
    if (category === 'feed' && feedMetric === 'feedAmount') value = sumMl(dayRecords)
    if (category === 'feed' && feedMetric === 'breastTime') value = Math.round(dayRecords.reduce((sum, record) => sum + breastSeconds(record), 0) / 60)
    if (category === 'sleep' && sleepMetric === 'sleepDuration') value = dayRecords.reduce((sum, record) => sum + sleepMinutes(record), 0)
    return { ...day, value }
  })

  const maxValue = yAxisMax(points.map(point => point.value), chartUnit)
  const labels = axisLabels(maxValue, chartUnit)
  const hasChartData = points.some(point => point.value > 0)
  const dayKeys = days.map(day => day.key)
  const periodRecords = activeRecords.filter(record => dayKeys.includes(record.date))
  const groupedRecords = periodRecords.slice(0, 20).reduce<Array<{ date: string, items: BabyRecord[] }>>((groups, record) => {
    const group = groups.find(item => item.date === record.date)
    if (group) {
      group.items.push(record)
    } else {
      groups.push({ date: record.date, items: [record] })
    }
    return groups
  }, [])

  const switchCategory = (next: Category) => {
    setCategory(next)
    if (next !== 'feed') setFeedFilter('all')
    if (next !== 'diaper') setDiaperFilter('all')
  }

  const recordDetail = (record: BabyRecord) => {
    if (record.type === 'sleep') {
      const minutes = sleepMinutes(record)
      return minutes > 0 ? formatMinutes(minutes) : record.detail
    }
    return record.detail
  }
  const categoryIndex = Math.max(0, topTabs.findIndex(tab => tab.key === category))
  const reportRangeIndex = Math.max(0, reportRanges.findIndex(item => item.key === reportRange))
  const feedMetricIndex = Math.max(0, feedMetrics.findIndex(item => item.key === feedMetric))
  const sleepMetricIndex = Math.max(0, sleepMetrics.findIndex(item => item.key === sleepMetric))

  return (
    <View className='report-page'>
      <View className='report-tabs'>
        <View
          className='report-tab-line'
          style={{
            width: `calc((100% - 14rpx) / ${topTabs.length})`,
            transform: `translateX(${categoryIndex * 100}%)`
          }}
        />
        {topTabs.map(tab => (
          <View
            key={tab.key}
            className={`report-tab ${category === tab.key ? 'report-tab--active' : ''}`}
            onClick={() => switchCategory(tab.key)}
          >
            {tab.label}
          </View>
        ))}
      </View>

      <View className='report-content'>
        <View className='report-range-tabs'>
          <View
            className='report-range-indicator'
            style={{
              width: `calc((100% - 14rpx) / ${reportRanges.length})`,
              transform: `translateX(${reportRangeIndex * 100}%)`
            }}
          />
          {reportRanges.map(item => (
            <View
              key={item.key}
              className={`report-range-tab ${reportRange === item.key ? 'report-range-tab--active' : ''}`}
              onClick={() => setReportRange(item.key)}
            >
              {item.label}
            </View>
          ))}
        </View>

        {category === 'feed' && (
          <View className='metric-tabs metric-tabs--three'>
            <View
              className='metric-indicator'
              style={{
                width: `calc((100% - 14rpx) / ${feedMetrics.length})`,
                transform: `translateX(${feedMetricIndex * 100}%)`
              }}
            />
            {feedMetrics.map(item => (
              <View
                key={item.key}
                className={`metric-tab ${feedMetric === item.key ? 'metric-tab--active' : ''}`}
                onClick={() => setFeedMetric(item.key)}
              >
                {item.label}
              </View>
            ))}
          </View>
        )}

        {category === 'sleep' && (
          <View className='metric-tabs metric-tabs--two'>
            <View
              className='metric-indicator'
              style={{
                width: `calc((100% - 14rpx) / ${sleepMetrics.length})`,
                transform: `translateX(${sleepMetricIndex * 100}%)`
              }}
            />
            {sleepMetrics.map(item => (
              <View
                key={item.key}
                className={`metric-tab ${sleepMetric === item.key ? 'metric-tab--active' : ''}`}
                onClick={() => setSleepMetric(item.key)}
              >
                {item.label}
              </View>
            ))}
          </View>
        )}

        <View className={`chart-card ${category === 'diaper' ? 'chart-card--flush' : ''}`}>
          <View className='chart-plot'>
            <View className='grid-lines'>
              {labels.map(label => <View className='grid-line' key={label} />)}
            </View>
            <View className={`bars ${reportRange === 30 ? 'bars--dense' : ''}`} style={{ gridTemplateColumns: `repeat(${points.length}, 1fr)` }}>
              {points.map(point => (
                <View className='bar-slot' key={point.key}>
                  <View
                    className='bar'
                    style={{ height: `${Math.max(0, Math.min(100, (point.value / maxValue) * 100))}%` }}
                  />
                </View>
              ))}
            </View>
          </View>
          <View className='axis-labels'>
            {labels.map(label => <Text key={label}>{label}</Text>)}
          </View>
          <Text className='axis-unit'>{chartUnit}</Text>
          {!hasChartData ? (
            <View className='chart-empty'>
              <Text>暂无统计数据</Text>
            </View>
          ) : null}
          <View className={`x-axis ${reportRange === 30 ? 'x-axis--dense' : ''}`} style={{ gridTemplateColumns: `repeat(${points.length}, 1fr)` }}>
            {points.map(point => <Text key={point.key}>{point.label}</Text>)}
          </View>
          <View className='range-track'>
            <View className='range-thumb' />
          </View>
        </View>

        {category === 'feed' && (
          <ScrollView scrollX className='legend-scroll'>
            <View className='legend-row'>
            {feedFilters.map(item => (
              <View
                key={item.key}
                className={`legend-item ${feedFilter === item.key ? 'legend-item--active' : ''}`}
                onClick={() => setFeedFilter(item.key)}
              >
                <Text className='legend-dot' style={{ background: item.color }} />
                <Text>{item.label}</Text>
              </View>
            ))}
            </View>
          </ScrollView>
        )}

        {category === 'diaper' && (
          <ScrollView scrollX className='legend-scroll'>
            <View className='legend-row legend-row--diaper'>
            {diaperFilters.map(item => (
              <View
                key={item.key}
                className={`legend-item ${diaperFilter === item.key ? 'legend-item--active' : ''}`}
                onClick={() => setDiaperFilter(item.key)}
              >
                <Text className='legend-dot' style={{ background: item.color }} />
                <Text>{item.label}</Text>
              </View>
            ))}
            </View>
          </ScrollView>
        )}

        <Text className='recent-title'>最近记录</Text>
        {groupedRecords.length > 0 ? (
          groupedRecords.map(group => (
            <View className='record-group' key={group.date}>
              <View className='record-day'>
                <Text className='record-day-dot' />
                <Text>{formatDateLabel(group.date)}</Text>
              </View>
              {group.items.map(record => (
                <View className='record-card' key={record.id}>
                  <Image className='record-icon' src={iconForRecordType(record.type)} mode='aspectFit' />
                  <View className='record-main'>
                    <Text className='record-line'>{record.title} · {recordDetail(record)}</Text>
                    {record.note ? <Text className='record-note'>备注：{record.note}</Text> : null}
                  </View>
                  <View className='record-meta'>
                    <Text className='record-time'>{record.time}</Text>
                    {record.authorRole ? <Text className='record-author'>由{record.authorRole}记录</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ))
        ) : (
          <View className='empty-report'>
            <Text className='empty-title'>暂无记录</Text>
            <Text className='empty-desc'>保存记录后，这里会自动生成统计报表</Text>
          </View>
        )}
      </View>
    </View>
  )
}

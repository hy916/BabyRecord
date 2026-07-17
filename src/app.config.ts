export default defineAppConfig({
  pages: [
    'pages/index/index',
    'pages/feed/index',
    'pages/diaper/index',
    'pages/sleep/index',
    'pages/pump/index',
    'pages/food/index',
    'pages/temperature/index',
    'pages/medicine/index',
    'pages/vaccine/index',
    'pages/illness/index',
    'pages/growth/index',
    'pages/report/index'
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#ffffff',
    navigationBarTitleText: '宝宝记录',
    navigationBarTextStyle: 'black'
  },
  lazyCodeLoading: 'requiredComponents'
})

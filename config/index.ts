import { defineConfig, type UserConfigExport } from '@tarojs/cli'
import TsconfigPathsPlugin from 'tsconfig-paths-webpack-plugin'
import devConfig from './dev'
import prodConfig from './prod'

class LegacyMiniJsPlugin {
  apply (compiler) {
    const babel = require('@babel/core')
    const fs = require('fs')
    const path = require('path')
    const presetEnv = require.resolve('@babel/preset-env')
    const pluginName = 'LegacyMiniJsPlugin'

    const transformFile = (filePath) => {
      const source = fs.readFileSync(filePath, 'utf8')
      const result = babel.transformSync(source, {
        filename: filePath,
        babelrc: false,
        configFile: false,
        compact: true,
        comments: false,
        sourceType: 'unambiguous',
        presets: [[presetEnv, {
          targets: {
            ios: '9',
            android: '5'
          },
          modules: false,
          forceAllTransforms: true
        }]]
      })

      if (result && result.code) {
        fs.writeFileSync(filePath, result.code)
      }
    }

    const walk = (dir) => {
      if (!fs.existsSync(dir)) return
      fs.readdirSync(dir).forEach(item => {
        const fullPath = path.join(dir, item)
        const stat = fs.statSync(fullPath)
        if (stat.isDirectory()) {
          walk(fullPath)
        } else if (fullPath.endsWith('.js')) {
          transformFile(fullPath)
        }
      })
    }

    compiler.hooks.done.tap(pluginName, () => {
      walk(compiler.outputPath)
    })
  }
}

// https://taro-docs.jd.com/docs/next/config#defineconfig-辅助函数
export default defineConfig<'webpack5'>(async (merge) => {
  const baseConfig: UserConfigExport<'webpack5'> = {
    projectName: 'baby-record-taro',
    date: '2026-7-10',
    designWidth: 750,
    deviceRatio: {
      640: 2.34 / 2,
      750: 1,
      375: 2,
      828: 1.81 / 2
    },
    sourceRoot: 'src',
    outputRoot: 'dist',
    plugins: [
      "@tarojs/plugin-generator"
    ],
    defineConstants: {
      RECORD_REMINDER_TEMPLATE_ID: JSON.stringify(process.env.TARO_APP_RECORD_REMINDER_TEMPLATE_ID || 'Xp1-dElxNG-SH_86m8Er-Jj11lrlCtZhF6wZnXtT_9E'),
      MEDICINE_REMINDER_TEMPLATE_ID: JSON.stringify(process.env.TARO_APP_MEDICINE_REMINDER_TEMPLATE_ID || 'pGLPWj7vUGHOHh4M_R0rHjQcMZPLR4xHr2CJiuiUFBM')
    },
    copy: {
      patterns: [
      ],
      options: {
      }
    },
    framework: 'react',
    compiler: {
      type: 'webpack5',
      prebundle: {
        enable: false
      }
    },
    cache: {
      enable: false // Webpack 持久化缓存配置，建议开启。默认配置请参考：https://docs.taro.zone/docs/config-detail#cache
    },
    mini: {
      postcss: {
        pxtransform: {
          enable: true,
          config: {

          }
        },
        cssModules: {
          enable: false, // 默认为 false，如需使用 css modules 功能，则设为 true
          config: {
            namingPattern: 'module', // 转换模式，取值为 global/module
            generateScopedName: '[name]__[local]___[hash:base64:5]'
          }
        }
      },
      webpackChain(chain) {
        chain.resolve.plugin('tsconfig-paths').use(TsconfigPathsPlugin)
        chain.plugin('legacy-mini-js').use(LegacyMiniJsPlugin)
      }
    },
    h5: {
      publicPath: '/',
      staticDirectory: 'static',
      output: {
        filename: 'js/[name].[hash:8].js',
        chunkFilename: 'js/[name].[chunkhash:8].js'
      },
      miniCssExtractPluginOption: {
        ignoreOrder: true,
        filename: 'css/[name].[hash].css',
        chunkFilename: 'css/[name].[chunkhash].css'
      },
      postcss: {
        autoprefixer: {
          enable: true,
          config: {}
        },
        cssModules: {
          enable: false, // 默认为 false，如需使用 css modules 功能，则设为 true
          config: {
            namingPattern: 'module', // 转换模式，取值为 global/module
            generateScopedName: '[name]__[local]___[hash:base64:5]'
          }
        }
      },
      webpackChain(chain) {
        chain.resolve.plugin('tsconfig-paths').use(TsconfigPathsPlugin)
      }
    },
    rn: {
      appName: 'taroDemo',
      postcss: {
        cssModules: {
          enable: false, // 默认为 false，如需使用 css modules 功能，则设为 true
        }
      }
    }
  }


  if (process.env.NODE_ENV === 'development') {
    // 本地开发构建配置（不混淆压缩）
    return merge({}, baseConfig, devConfig)
  }
  // 生产构建配置（默认开启压缩混淆等）
  return merge({}, baseConfig, prodConfig)
})

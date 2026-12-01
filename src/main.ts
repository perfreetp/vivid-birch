import { createApp } from 'vue'
import App from './App.vue'
import { store, getView } from './state/store'
import './style.css'

createApp(App).mount('#app')

// 自检 / 自动化评审钩子（只读状态与地图实例）
;(window as any).__ecocorridor = { store, getView }

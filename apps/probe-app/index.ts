import { registerRootComponent } from 'expo'
import App from './App'
import { coverViewportOnRequest } from './viewport'

coverViewportOnRequest()
registerRootComponent(App)

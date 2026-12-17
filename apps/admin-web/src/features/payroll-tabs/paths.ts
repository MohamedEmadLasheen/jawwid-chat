import type { Tab } from './api'

/** Finance > Payroll (المرتبات) tab addresses. Teacher pay keeps /payroll; every department tab is a URL of its own. */
export const payrollTabPath = (tab: Tab): string => `/payroll/${tab}`

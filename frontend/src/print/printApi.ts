import { api } from '../api/client'

export type PrintJob = {
  id: number
  original_filename: string
  page_count: number
  copies: number
  colour: boolean
  unit_rate: string
  charge: string
  created_at: string
}

export type PrintList = { items: PrintJob[]; total: string }

export const getPrintJobs = async () => (await api.get<PrintList>('/print-jobs')).data

export const uploadPrintJob = async (file: File, copies: number, colour: boolean) => {
  const body = new FormData()
  body.append('file', file)
  body.append('copies', String(copies))
  body.append('colour', String(colour))
  return (await api.post<PrintJob>('/print-jobs', body)).data
}

export const deletePrintJob = async (id: number) => (await api.delete<PrintList>(`/print-jobs/${id}`)).data

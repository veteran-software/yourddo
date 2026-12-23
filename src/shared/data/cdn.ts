/// <reference types="vite/client" />
export const cdnBaseUrl = import.meta.env?.DEV ? '/data-cdn' : 'https://cdn.yourddo.com'

export const parseJson = async (response: Response, label: string): Promise<unknown> => {
  try {
    return await response.json()
  } catch (cause) {
    throw new Error(`Invalid ${label} response: expected valid JSON`, { cause })
  }
}

export const fetchResponse = async (url: string, label: string, init?: RequestInit): Promise<Response> => {
  let response: Response

  try {
    response = await fetch(url, init)
  } catch (cause) {
    throw new Error(`${label} request failed: ${url}`, { cause })
  }

  if (!response.ok) {
    throw new Error(`${label} request failed: ${response.status.toString()} ${response.statusText}`)
  }

  return response
}

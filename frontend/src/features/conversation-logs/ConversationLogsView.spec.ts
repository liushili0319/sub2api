import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { searchApiKeys, searchUsers } from '@/api/admin/usage'
import ConversationLogsView from './ConversationLogsView.vue'
import { conversationAPI } from './api'

vi.mock('./api', () => ({ conversationAPI: { config: vi.fn(), save: vi.fn(), list: vi.fn(), detail: vi.fn(), remove: vi.fn() } }))
vi.mock(import('@/api/admin/usage'), async (importOriginal) => ({
  ...await importOriginal(),
  searchApiKeys: vi.fn(),
  searchUsers: vi.fn(),
}))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ locale: { value: 'zh-CN' }, t: (key: string) => key }),
}))

enableAutoUnmount(afterEach)
afterEach(() => vi.useRealTimers())
const record = { id: 1, request_id: 'test-request', user_id: 7, api_key_id: 9, user_label: 'test@example.test', key_name: 'test-key', created_at: '2026-10-24T13:00:00Z', endpoint: '/v1/chat/completions', model: 'mock-chat', stream: true, status_code: 200, outcome: 'completed', duration_ms: 100, prompt: '<script>alert(1)</script>', answer: 'model reply', request_truncated: false, response_truncated: false, request_body: '{"messages":[]}', response_body: 'data: [DONE]', tool_calls: [], request_bytes: 128, response_bytes: 64, redacted: true }
const runtime = { config: { enabled: false, retention_days: 7, max_body_bytes: 1048576, redact_sensitive: true }, dropped_records: 0, failed_writes: 0, saved_records: 0, queue_depth: 0, websocket_capture: false }

function render() {
  return mount(ConversationLogsView, { global: { stubs: { Teleport: true, AppLayout: { template: '<div><slot /></div>' }, BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' } } } })
}

async function selectBySearch(wrapper: ReturnType<typeof render>, trigger: string, keyword: string) {
  await wrapper.get(trigger).trigger('click')
  await wrapper.get('[role="combobox"]').setValue(keyword)
  await vi.advanceTimersByTimeAsync(300)
  await wrapper.get('[role="option"]').trigger('click')
}

describe('conversation log admin view', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(conversationAPI.config).mockResolvedValue(structuredClone(runtime))
    vi.mocked(conversationAPI.list).mockResolvedValue({ items: [record], total: 1, page: 1, page_size: 20 })
    vi.mocked(conversationAPI.detail).mockResolvedValue(record)
  })
  it('renders prompts as text and opens the detail view', async () => {
    const wrapper = render(); await flushPromises()
    expect(wrapper.text()).toContain(record.prompt)
    expect(wrapper.find('script').exists()).toBe(false)
    const view = wrapper.findAll('button').find(b => b.text() === '查看')!
    await view.trigger('click'); await flushPromises()
    expect(conversationAPI.detail).toHaveBeenCalledWith(1)
    expect(wrapper.text()).toContain('完整请求上下文')
    expect(wrapper.text()).toContain('model reply')
  })
  it('combines the selected user and API key filters and clears each independently', async () => {
    vi.useFakeTimers()
    vi.mocked(searchUsers).mockResolvedValue([
      { id: 7, username: 'Alice', email: 'alice@example.test', deleted: false },
      { id: 9, username: 'Alice', email: 'alice2@example.test', deleted: true },
    ])
    vi.mocked(searchApiKeys).mockResolvedValue([
      { id: 24, name: 'Build', user_id: 9 },
      { id: 25, name: 'Build', user_id: 9 },
    ])
    vi.mocked(conversationAPI.list).mockResolvedValue({ items: [record], total: 25, page: 1, page_size: 20 })
    const wrapper = render()
    await flushPromises()

    await wrapper.findAll('button').find((button) => button.text() === '下一页')!.trigger('click')
    await flushPromises()
    expect(conversationAPI.list).toHaveBeenLastCalledWith({ page: 2, page_size: 20 })
    await wrapper.get('input[placeholder="搜索问题或回答"]').setValue('example prompt')

    const userFilter = wrapper.get('#conversation-user-filter')
    await userFilter.trigger('click')
    await wrapper.get('input[placeholder="输入用户名或邮箱"]').setValue(' Alice ')
    await vi.advanceTimersByTimeAsync(300)
    expect(searchUsers).toHaveBeenCalledWith('Alice')
    const options = wrapper.findAll('[role="option"]')
    expect(options.map((option) => option.text())).toEqual([
      'Alice · alice@example.test',
      'Alice · alice2@example.test (已删除)',
    ])

    await options[1].trigger('click')
    await flushPromises()
    expect(userFilter.text()).toContain('Alice · alice2@example.test')
    expect(userFilter.attributes('aria-label')).toContain('Alice · alice2@example.test')
    expect(conversationAPI.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20, q: 'example prompt', user_id: 9 })

    const keyFilter = wrapper.get('#conversation-key-filter')
    await keyFilter.trigger('click')
    await wrapper.get('input[placeholder="输入密钥名称"]').setValue(' Bui ')
    await vi.advanceTimersByTimeAsync(300)
    expect(searchApiKeys).toHaveBeenCalledWith(9, 'Bui')
    expect(conversationAPI.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20, q: 'example prompt', user_id: 9 })
    const keys = wrapper.findAll('[role="option"]')
    expect(keys.map((key) => key.text())).toEqual(['Build · #24', 'Build · #25'])
    await keys[1].trigger('click')
    await flushPromises()
    expect(keyFilter.text()).toContain('Build · #25')
    expect(conversationAPI.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20, q: 'example prompt', user_id: 9, api_key_id: 25 })

    await userFilter.trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.get('[role="option"]').text()).toBe('全部用户')
    await wrapper.get('[role="combobox"]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(userFilter.text()).toContain('全部用户')
    expect(conversationAPI.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20, q: 'example prompt', api_key_id: 25 })

    await keyFilter.get('[aria-label="Clear selection"]').trigger('click')
    await flushPromises()
    expect(conversationAPI.list).toHaveBeenLastCalledWith({ page: 1, page_size: 20, q: 'example prompt' })
  })
  it('closes the key search on user clear and ignores a late result from that user', async () => {
    vi.useFakeTimers()
    vi.mocked(searchUsers).mockResolvedValue([{ id: 7, username: 'Alice', email: 'alice@example.test', deleted: false }])
    vi.mocked(searchApiKeys)
      .mockResolvedValueOnce([{ id: 25, name: 'Build', user_id: 7 }])
      .mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve([
        { id: 26, name: 'Old scope', user_id: 7 },
      ]), 700)))
      .mockResolvedValueOnce([{ id: 27, name: 'Global', user_id: 8 }])
    const wrapper = render()
    await flushPromises()
    await selectBySearch(wrapper, '#conversation-user-filter', 'Alice')
    await selectBySearch(wrapper, '#conversation-key-filter', 'Build')

    const keyFilter = wrapper.get('#conversation-key-filter')
    await keyFilter.trigger('click')
    await wrapper.get('[role="combobox"]').setValue('Old')
    await vi.advanceTimersByTimeAsync(300)
    expect(searchApiKeys).toHaveBeenLastCalledWith(7, 'Old')
    vi.mocked(conversationAPI.list).mockClear()
    await wrapper.get('#conversation-user-filter [aria-label="Clear selection"]').trigger('click')
    expect(keyFilter.attributes('aria-expanded')).toBe('false')
    expect(keyFilter.text()).toContain('Build · #25')
    expect(conversationAPI.list).toHaveBeenCalledTimes(1)
    expect(conversationAPI.list).toHaveBeenCalledWith({ page: 1, page_size: 20, api_key_id: 25 })

    await keyFilter.trigger('click')
    const input = wrapper.get<HTMLInputElement>('[role="combobox"]')
    expect(input.element.value).toBe('')
    expect(wrapper.get('[role="option"]').text()).toBe('全部密钥')
    await input.setValue('Global')
    await vi.advanceTimersByTimeAsync(700)
    expect(searchApiKeys).toHaveBeenLastCalledWith(undefined, 'Global')
    expect(wrapper.get('[role="option"]').text()).toBe('Global · #27')
  })

  it('closes the open key picker on clear, cancels its queued search and reloads with the other filters', async () => {
    vi.useFakeTimers()
    vi.mocked(searchApiKeys).mockResolvedValueOnce([{ id: 25, name: 'Build', user_id: 7 }])
      .mockResolvedValueOnce([{ id: 26, name: 'Backup', user_id: 7 }])
    const wrapper = render()
    await flushPromises()
    await wrapper.get('input[placeholder="搜索问题或回答"]').setValue('test prompt')
    await selectBySearch(wrapper, '#conversation-key-filter', 'Build')

    const keyFilter = wrapper.get('#conversation-key-filter')
    await keyFilter.trigger('click')
    const input = wrapper.get('[role="combobox"]')
    await input.setValue('Back')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.get('[role="option"]').text()).toBe('Backup · #26')
    await input.setValue('Backup')
    vi.mocked(conversationAPI.list).mockClear()
    await keyFilter.get('[aria-label="Clear selection"]').trigger('click')
    expect(keyFilter.attributes('aria-expanded')).toBe('false')
    expect(keyFilter.text()).toBe('全部密钥')
    expect(conversationAPI.list).toHaveBeenCalledTimes(1)
    expect(conversationAPI.list).toHaveBeenCalledWith({ page: 1, page_size: 20, q: 'test prompt' })

    await keyFilter.trigger('click')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.get<HTMLInputElement>('[role="combobox"]').element.value).toBe('')
    expect(wrapper.find('[role="option"]').exists()).toBe(false)
    expect(searchApiKeys).toHaveBeenCalledTimes(2)
  })

  it('invalidates the previous search as soon as the keyword changes or the dropdown closes', async () => {
    vi.useFakeTimers()
    vi.mocked(searchUsers).mockResolvedValueOnce([
      { id: 7, username: 'Alice', email: 'alice@example.test', deleted: false },
    ])
    const wrapper = render()
    await flushPromises()
    const userFilter = wrapper.get('#conversation-user-filter')
    await userFilter.trigger('click')
    const userSearch = wrapper.get('[role="combobox"]')
    await userSearch.setValue('Alice')
    await vi.advanceTimersByTimeAsync(300)
    await userSearch.trigger('keydown', { key: 'ArrowDown' })
    const activeUser = wrapper.get('[role="option"]')
    expect(wrapper.get('[role="combobox"]').element.getAttribute('aria-activedescendant')).toBe(activeUser.attributes('id'))

    await userSearch.trigger('keydown', { key: 'Escape' })
    await userFilter.trigger('click')
    expect(wrapper.find('[role="option"]').exists()).toBe(false)

    vi.mocked(searchUsers).mockResolvedValueOnce([
      { id: 7, username: 'Alice', email: 'alice@example.test', deleted: false },
    ])
    const reopenedSearch = wrapper.get('[role="combobox"]')
    await reopenedSearch.setValue('Alice')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.get('[role="option"]').text()).toContain('Alice')

    await reopenedSearch.setValue('Bob')
    await reopenedSearch.trigger('keydown', { key: 'Enter' })
    expect(wrapper.find('[role="option"]').exists()).toBe(false)
    expect(conversationAPI.list).toHaveBeenCalledTimes(1)
  })
  it('shows user messages in request order without assistant messages', async () => {
    vi.mocked(conversationAPI.detail).mockResolvedValue({ ...record, request_body: JSON.stringify({ messages: [
      { role: 'system', content: 'system instruction' },
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: 'Previous answer' },
      { role: 'user', content: [{ type: 'text', text: 'Second question' }, { type: 'image_url', image_url: { url: 'https://example.test/image' } }] }
    ] }) })
    const wrapper = render(); await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === '查看')!.trigger('click'); await flushPromises()
    const messages = wrapper.get('[data-test="user-messages"]').findAll('li')
    expect(messages).toHaveLength(2)
    expect(messages[0].text()).toContain('First question')
    expect(messages[1].text()).toContain('Second question')
    expect(messages[1].text()).toContain('[图片]')
    expect(wrapper.get('[data-test="user-messages"]').text()).not.toContain('Previous answer')
    expect(wrapper.text()).toContain('完整请求上下文')
  })
  it('displays Responses input strings and falls back when the request was not captured', async () => {
    vi.mocked(conversationAPI.detail).mockResolvedValueOnce({ ...record, request_body: JSON.stringify({ input: 'Responses question' }) })
      .mockResolvedValueOnce({ ...record, request_body: '{' })
    const wrapper = render(); await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === '查看')!.trigger('click'); await flushPromises()
    expect(wrapper.get('[data-test="user-messages"]').text()).toContain('Responses question')
    await wrapper.findAll('button').find(b => b.text() === '关闭')!.trigger('click')
    await wrapper.findAll('button').find(b => b.text() === '查看')!.trigger('click'); await flushPromises()
    expect(wrapper.find('[data-test="user-messages"]').exists()).toBe(false)
    expect(wrapper.text()).toContain(record.prompt)
  })
  it('shows user messages from Responses input arrays', async () => {
    vi.mocked(conversationAPI.detail).mockResolvedValue({ ...record, request_body: JSON.stringify({ input: [
      { role: 'user', content: [{ type: 'input_text', text: 'First input' }] },
      { role: 'assistant', content: [{ type: 'output_text', text: 'Previous response' }] },
      { role: 'user', content: 'Second input' }
    ] }) })
    const wrapper = render(); await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === '查看')!.trigger('click'); await flushPromises()
    const messages = wrapper.get('[data-test="user-messages"]').findAll('li')
    expect(messages).toHaveLength(2)
    expect(messages[0].text()).toContain('First input')
    expect(messages[1].text()).toContain('Second input')
  })
  it('requires an explicit save to enable capture at 8 MiB', async () => {
    const wrapper = render(); await flushPromises()
    await wrapper.get('[data-test="capture-enabled"]').setValue(true)
    await wrapper.get('form select').setValue('8388608')
    expect(conversationAPI.save).not.toHaveBeenCalled()
    await wrapper.findAll('form')[0].trigger('submit'); await flushPromises()
    expect(conversationAPI.save).toHaveBeenCalledWith({ enabled: true, retention_days: 7, max_body_bytes: 8388608, redact_sensitive: true })
  })
  it('saves the explicit redaction choice only after submitting', async () => {
    const wrapper = render(); await flushPromises()
    await wrapper.get('[data-test="capture-redaction"]').setValue(false)
    expect(conversationAPI.save).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('脱敏关闭')
    await wrapper.findAll('form')[0].trigger('submit'); await flushPromises()
    expect(conversationAPI.save).toHaveBeenCalledWith({ enabled: false, retention_days: 7, max_body_bytes: 1048576, redact_sensitive: false })
  })
  it('uses the record mode rather than the current setting in detail labels', async () => {
    vi.mocked(conversationAPI.detail).mockResolvedValue({ ...record, redacted: false })
    const wrapper = render(); await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === '查看')!.trigger('click'); await flushPromises()
    expect(wrapper.text()).toContain('JSON，未脱敏')
    expect(wrapper.text()).not.toContain('JSON，已脱敏')
  })
  it('shows an empty-state instruction instead of fake history', async () => {
    vi.mocked(conversationAPI.list).mockResolvedValue({ items: [], total: 0, page: 1, page_size: 20 })
    const wrapper = render(); await flushPromises()
    expect(wrapper.text()).toContain('暂无记录')
  })
})

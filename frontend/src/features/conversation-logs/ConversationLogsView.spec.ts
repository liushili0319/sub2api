import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ConversationLogsView from './ConversationLogsView.vue'
import { conversationAPI } from './api'

vi.mock('./api', () => ({ conversationAPI: { config: vi.fn(), save: vi.fn(), list: vi.fn(), detail: vi.fn(), remove: vi.fn() } }))
vi.mock('vue-i18n', async (importOriginal) => ({ ...await importOriginal<typeof import('vue-i18n')>(), useI18n: () => ({ locale: { value: 'zh-CN' } }) }))
const record = { id: 1, request_id: 'test-request', user_id: 7, api_key_id: 9, user_label: 'test@example.test', key_name: 'test-key', created_at: '2026-10-24T13:00:00Z', endpoint: '/v1/chat/completions', model: 'mock-chat', stream: true, status_code: 200, outcome: 'completed', duration_ms: 100, prompt: '<script>alert(1)</script>', answer: 'model reply', request_truncated: false, response_truncated: false, request_body: '{"messages":[]}', response_body: 'data: [DONE]', tool_calls: [], request_bytes: 128, response_bytes: 64, redacted: true }
const runtime = { config: { enabled: false, retention_days: 7, max_body_bytes: 1048576, redact_sensitive: true }, dropped_records: 0, failed_writes: 0, saved_records: 0, queue_depth: 0, websocket_capture: false }

function render() {
  return mount(ConversationLogsView, { global: { stubs: { AppLayout: { template: '<div><slot /></div>' }, BaseDialog: { props: ['show'], template: '<div v-if="show"><slot /><slot name="footer" /></div>' } } } })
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

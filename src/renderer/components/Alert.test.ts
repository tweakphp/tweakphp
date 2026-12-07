// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import Alert from './Alert.vue'

describe('Alert', () => {
  it('renders info variant with status role by default', () => {
    const wrapper = mount(Alert, {
      slots: { default: 'OpenSSH, PEM, and PuTTY (.ppk) keys are supported' },
    })

    const root = wrapper.get('[role="status"]')
    expect(root.classes()).toContain('border-sky-500/30')
    expect(root.text()).toContain('OpenSSH, PEM, and PuTTY (.ppk) keys are supported')
  })

  it('renders error variant with alert role and optional title', () => {
    const wrapper = mount(Alert, {
      props: { variant: 'error', title: 'Connection failed' },
      slots: { default: 'Timed out' },
    })

    const root = wrapper.get('[role="alert"]')
    expect(root.classes()).toContain('border-red-500/30')
    expect(root.text()).toContain('Connection failed')
    expect(root.text()).toContain('Timed out')
  })

  it('renders warning and success variants and supports custom role override', () => {
    const warning = mount(Alert, {
      props: { variant: 'warning', role: 'alert', title: 'PHP path is not set' },
      slots: { default: 'Configure PHP' },
    })
    expect(warning.get('[role="alert"]').classes()).toContain('border-amber-500/30')

    const success = mount(Alert, {
      props: { variant: 'success' },
      slots: { default: 'Saved' },
    })
    expect(success.get('[role="status"]').classes()).toContain('border-emerald-500/30')
  })

  it('emits dismiss when dismissible button is clicked', async () => {
    const wrapper = mount(Alert, {
      props: { dismissible: true, dismissLabel: 'Dismiss notice' },
      slots: { default: 'Notice' },
    })

    await wrapper.get('button[aria-label="Dismiss notice"]').trigger('click')
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })
})

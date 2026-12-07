// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ErrorBanner from './ErrorBanner.vue'

describe('ErrorBanner', () => {
  it('renders a friendly summary and toggles technical details', async () => {
    const wrapper = mount(ErrorBanner, {
      props: {
        error:
          'failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running',
        dismissible: true,
      },
    })

    expect(wrapper.text()).toContain(
      'Could not connect to Docker. Make sure the Docker daemon is running and accessible.'
    )
    expect(wrapper.find('pre').exists()).toBe(false)

    const toggle = wrapper.findAll('button').find(b => b.text().includes('Show details'))
    expect(toggle).toBeDefined()
    await toggle!.trigger('click')

    expect(wrapper.find('pre').exists()).toBe(true)
    expect(wrapper.find('pre').text()).toContain('dockerDesktopLinuxEngine')
    expect(wrapper.text()).toContain('Hide details')

    await wrapper.get('button[aria-label="Dismiss error"]').trigger('click')
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })

  it('omits details toggle for simple validation errors', () => {
    const wrapper = mount(ErrorBanner, {
      props: {
        error: 'Working directory is required.',
      },
    })

    expect(wrapper.text()).toContain('Working directory is required.')
    expect(wrapper.text()).not.toContain('Show details')
  })
})

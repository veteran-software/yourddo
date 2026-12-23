import { Button, Code, List, Modal, Stack, Text } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { IconBook } from '@tabler/icons-react'

export default function InstallationGuide() {
  const [opened, { open, close }] = useDisclosure(false)
  return (
    <>
      <Button variant='default' leftSection={<IconBook size={18} />} onClick={open}>
        Installation guide
      </Button>
      <Modal opened={opened} onClose={close} title='Installing a DDO UI skin' size='lg'>
        <Stack style={{ overflowWrap: 'anywhere' }}>
          <List type='ordered' spacing='sm'>
            <List.Item>Download the ZIP file and close the DDO client.</List.Item>
            <List.Item>
              Open <Code>Documents\Dungeons and Dragons Online\ui\skins</Code> in Windows. Create the <Code>ui</Code>{' '}
              and <Code>skins</Code> folders if missing.
            </List.Item>
            <List.Item>
              Extract the ZIP. Place each skin folder directly inside <Code>skins</Code>. Check for{' '}
              <Code>skins\ThemeName\SkinDefinition.xml</Code>. If you see two nested theme folders, move the inner
              folder up one level with all its files.
            </List.Item>
            <List.Item>
              Restart DDO. Open <b>Options → UI Settings</b>, scroll to <b>Current User Skin</b> and select your skin.
            </List.Item>
          </List>
          <Text>
            <b>Restore the original UI</b> by choosing the default entry in Current User Skin.
          </Text>
          <Text>
            <b>To update</b>, close DDO and move the old skin folder outside <Code>skins</Code> as a backup. Install the
            new ZIP following the steps above.
          </Text>
        </Stack>
      </Modal>
    </>
  )
}

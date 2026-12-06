export function checklistStorageKeys(setupId: string) {
  return {
    character: 'yourddo:farming-character:' + setupId,
    gearProgress: 'yourddo:farming-progress:' + setupId,
    binding: 'yourddo:crafting-binding:' + setupId,
    craftingProgress: 'yourddo:crafting-progress:' + setupId
  }
}

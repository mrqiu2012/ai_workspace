// Older catalogs appended the category to the directory name when an app had no display name.
export function projectDisplayName(project, name=project.chineseName) {
  if(project.type==='应用' && name===project.name+'（应用）')return project.name;
  return name||project.name;
}

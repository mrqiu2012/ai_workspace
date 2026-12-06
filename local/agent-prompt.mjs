// The project includes the scope and inputs selected for this particular operation.
export function projectPrompt(project, goal) {
  return '项目：' + (typeof project === 'string' ? project : JSON.stringify(project)) + '\n目标：' + goal;
}

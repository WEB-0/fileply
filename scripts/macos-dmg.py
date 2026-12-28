"""dmgbuild settings for the drag-to-Applications installer."""
import os
root = defines['root']
app = os.path.join(root, 'Fileply.app')
format = 'UDZO'
filesystem = 'HFS+'
files = [app]
icon = os.path.join(app, 'Contents', 'Resources', 'Fileply.icns')
symlinks = {'Applications': '/Applications'}
background = os.path.join(root, 'installer.png')
window_rect = ((145, 150), (562, 320))
icon_locations = {'Fileply.app': (143, 167), 'Applications': (419, 167)}
icon_size = 102
text_size = 14
show_status_bar = show_sidebar = show_toolbar = False

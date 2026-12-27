"""Build the optional title font from the WOFF2 in WEB-0/seoul-display-type.
Run with uv run --with 'fonttools[woff]' scripts/subset_titles.py path/to/SeoulPleat-Regular.woff2
The web app only needs the built asset and accompanying OFL text.
"""

from pathlib import Path
import sys
from fontTools import subset
from fontTools.ttLib import TTFont

text = 'Fileply 파일을 여기에 놓으세요 Drop files here'
font = TTFont(sys.argv[1], recalcTimestamp=False)
if font['name'].getDebugName(6) != 'SeoulPleat-Regular':
    raise ValueError('Expected Seoul Pleat Regular')
if set(map(ord, text)) - font.getBestCmap().keys():
    raise ValueError('Missing title characters')
options = subset.Options()
options.name_IDs = ['*']
options.name_languages = ['*']
builder = subset.Subsetter(options)
builder.populate(text=text)
builder.subset(font)

# Give the subset its own family name, preserving the original author and license.
family = 'Fileply Pleat'
ps_name = 'FileplyPleat-Regular'
names = {1: family, 3: '2.000;Fileply;' + ps_name, 4: family + ' Regular', 6: ps_name, 16: family}
for record in font['name'].names:
    if record.nameID in names:
        record.string = names[record.nameID].encode(record.getEncoding())
cff = font['CFF '].cff
top = cff.topDictIndex[0]
cff.fontNames[0] = ps_name
top.FamilyName = family
top.FullName = family + ' Regular'
font.flavor = 'woff2'
font.save(Path(__file__).resolve().parents[1] / 'assets' / 'fileply-pleat.woff2')

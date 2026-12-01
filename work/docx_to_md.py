from docx import Document
from docx.oxml.ns import qn
from pathlib import Path

source=Path('outputs/quiz_game_engine_plan_ko.docx')
target=Path('outputs/quiz_game_engine_plan_ko.md')
doc=Document(source)
lines=[]
for child in doc.element.body.iterchildren():
    if child.tag == qn('w:p'):
        from docx.text.paragraph import Paragraph
        p=Paragraph(child,doc)
        text=p.text.strip()
        if not text: continue
        style=p.style.name
        prefix={'Title':'# ','Heading 1':'## ','Heading 2':'### '}.get(style,'')
        lines.extend([prefix+text,''])
    elif child.tag == qn('w:tbl'):
        from docx.table import Table
        t=Table(child,doc)
        rows=[[c.text.strip().replace('|','\\|').replace('\n','<br>') for c in r.cells] for r in t.rows]
        if not rows: continue
        lines.append('| '+' | '.join(rows[0])+' |')
        lines.append('| '+' | '.join(['---']*len(rows[0]))+' |')
        for row in rows[1:]: lines.append('| '+' | '.join(row)+' |')
        lines.append('')
target.write_text('\n'.join(lines).rstrip()+'\n',encoding='utf-8')
print(target, len(lines))

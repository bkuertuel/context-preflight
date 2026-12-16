"""An independent checker for the public Amberline exercise. No account needed."""
def decide(text):
    def unknown(reason):
        return {"decision":"UNKNOWN", "reason":reason}
    lines=text.splitlines()
    if not lines:
        return unknown("empty log")
    header=lines.pop(0).split("\t")
    if len(header)!=3 or header[0]!="ITEM" or not header[1] or header[2]!=str(len(lines)):
        return unknown("invalid header or incomplete log")
    revision=0
    wording=None
    changes=[]
    reviews={}
    skipped=[]
    blocked={}
    for n,line in enumerate(lines,1):
        parts=line.split("\t")
        if len(parts)!=3 or parts[0]!=str(n) or not parts[2].strip():
            return unknown(f"invalid event {n}")
        _,kind,value=parts
        if n==1 and kind!="SET":
            return unknown("missing initial wording")
        if kind=="SET":
            if value!=wording:
                revision+=1
                wording=value
                changes.append(n)
        elif kind=="REVIEW":
            if not value.isascii() or not value.isdecimal() or len(value)>9 or value[0]=="0" or int(value)>revision:
                return unknown(f"invalid review {n}")
            if int(value)==revision:
                reviews[revision]=n
            else:
                skipped.append(n)
        elif kind=="BLOCK" and value not in blocked:
            blocked[value]=n
        elif kind=="CLOSE" and value in blocked:
            del blocked[value]
        elif kind!="NOTE":
            return unknown(f"unknown or conflicting event {n}")
    if not changes:
        return unknown("missing wording")
    return dict(item=header[1],decision="STOP" if blocked else ("GO" if revision in reviews else "CHECK"),
                revision=revision,wording=wording,changes=changes,review=reviews.get(revision),
                staleReviews=skipped,openDependencies=blocked)

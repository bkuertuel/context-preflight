from itertools import product
from pathlib import Path
from review import decide

base=Path(__file__).resolve().parent
def read(name):return (base/name).read_text(encoding="utf-8").strip()
def log(rows):
    return "ITEM\tDEMO\t"+str(len(rows))+"\n"+"\n".join(str(i)+'\t'+row for i,row in enumerate(rows,1))

def test():
    before,after=map(read,("before.tsv","after.tsv"))
    a,b=decide(before),decide(after)
    assert a['wording']==b['wording']=="Include shipping"
    assert (a['decision'],b['decision'],b['staleReviews'])==('GO','CHECK',[6])
    assert (a['revision'],b['revision'])==(1,3)
    # Independent reference: with a review of the initial wording, the
    # presence of B is sufficient to require review even after a return to A.
    total=0
    for length in range(7):
        for history in product('ABN',repeat=length):
            rows=['SET\tA','REVIEW\t1']+[('SET\t'+x if x!='N' else 'NOTE\tDone') for x in history]+['REVIEW\t1']
            state=decide(log(rows))
            expected='CHECK' if 'B' in history else 'GO'
            assert state['decision']==expected
            assert decide(log(rows+['BLOCK\tvendor']))['decision']=='STOP'
            assert decide(log(rows+['BLOCK\tvendor','CLOSE\tvendor']))['decision']==expected
            total+=1
    assert total==1093
    assert decide(log(['SET\tA','SET\tB','REVIEW\t2','REVIEW\t1']))['decision']=='GO'
    assert decide(log(['SET\tA','REVIEW\t1','BLOCK\tone','BLOCK\ttwo','CLOSE\tone']))['openDependencies']=={'two':4}
    assert decide(log(['SET\tA','REVIEW\t1','SET\tA ']))['decision']=='CHECK'
    assert decide(log(['SET\tA','SET\tB','SET\tA','REVIEW\t3']))['decision']=='GO'
    invalid=["",log([]), log(['REVIEW\t1']),log(['SET\tA','REVIEW\t0']),log(['SET\tA','REVIEW\t2']),
             log(['SET\tA','REVIEW\t01']),log(['SET\tA','CLOSE\td']),log(['SET\tA','BLOCK\td','BLOCK\td']),
             log(['SET\tA','UNDEFINED\tx']),log(['SET\tA','NOTE\t  ']),log(['SET\tA','NOTE\tx\ty']),
             after.replace('4\tSET','3\tSET'),after.replace('3\tSET','7\tSET'),
             after.replace('AMB-27\t6','AMB-27\t7'),after.replace('AMB-27\t6','AMB-27\t5')]
    lines=after.splitlines()
    invalid.extend('\n'.join(lines[:i]+lines[i+1:]) for i in range(len(lines)))
    for bad in invalid:
        assert decide(bad)['decision']=='UNKNOWN',bad
    print(f"{total} histories, each with and without a blocker and again after closure. {len(invalid)} incomplete or invalid logs refused.")

if __name__=="__main__":
    test()

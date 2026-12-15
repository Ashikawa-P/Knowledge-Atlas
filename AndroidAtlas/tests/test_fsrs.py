"""Cross-check native FSRS-6 against the exact upstream Python wheel shipped with Desktop."""
import math, os, random, subprocess, sys
from pathlib import Path
from datetime import datetime, timedelta, timezone
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'reference'))
from atlas_store import Scheduler, Card, Rating
scheduler=Scheduler(enable_fuzzing=False)
def test():
    rng=random.Random(72); lines=[]; expected=[]; start=datetime(2026,1,1,tzinfo=timezone.utc)
    for i in range(160):
        c=Card(card_id=1,due=start)
        for k in range(15):
            at=c.due+timedelta(days=rng.choice([0,0,0,0,1,2,7,30,90]),seconds=rng.choice([0,5,50]))
            rating=Rating(rng.randint(1,4))
            fmt=lambda v:'null' if v is None else str(v)
            lines.append(','.join(map(fmt,[c.state.value,c.step,c.stability,c.difficulty,c.last_review.isoformat() if c.last_review else None,int(rating),at.isoformat()])))
            c,_=scheduler.review_card(c,rating,review_datetime=at)
            expected.append(c)
    exe=os.environ.get('ECJ_JAR','/tmp/atlas-sdk/ecj.jar')
    out=root/'build'/'parity';out.mkdir(parents=True,exist_ok=True)
    subprocess.run(['java','-jar',exe,'-17','-proc:none','-d',str(out),str(root/'src/org/gabriel/kanjiatlas/Fsrs.java'),str(root/'tests/FsrsParity.java')],check=True)
    got=subprocess.run(['java','-cp',str(out),'org.gabriel.kanjiatlas.FsrsParity'],input='\n'.join(lines)+'\n',text=True,check=True,capture_output=True).stdout.splitlines()
    assert len(got)==len(expected)
    for i,(row,ref) in enumerate(zip(got,expected)):
        state,step,s,d,due=row.split(',')
        assert int(state)==ref.state.value,(i,row,ref)
        assert (None if step=='null' else int(step))==ref.step,(i,row,ref)
        assert math.isclose(float(s),ref.stability,rel_tol=1e-12,abs_tol=1e-12),(i,row,ref)
        assert math.isclose(float(d),ref.difficulty,rel_tol=1e-12,abs_tol=1e-12),(i,row,ref)
        assert datetime.fromisoformat(due)==ref.due,(i,row,ref)
    print(f'{len(got)} FSRS comparisons: state, step, stability, difficulty and due match.')
if __name__=='__main__':test()

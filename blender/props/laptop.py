'''Open laptop. laptop_screen is a separate UV quad (pal_screen).'''
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from common import *
import soft

reset()
join(soft.laptop('l_'), 'laptop')
scale_all(1.3)
require_parts(['laptop_screen'])
export()
